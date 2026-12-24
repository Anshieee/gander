# PROTOTYPE. python3 -I spikes/macho-coverage/coverage.py (reads macOS system binaries, writes nothing)
# Survey: Mach-O load commands in system binaries, and file bytes no load command/section/header points to.
import struct,os,collections,sys
cmds=collections.Counter(); files=0; tot=0; gap=0; nonzero=0; worst=[]
LED={0x1d,0x1e,0x26,0x29,0x2b,0x2e,0x33|0x80000000,0x34|0x80000000,0x36,0x37,0x38,0x3a}
def one(d,base,size,p):
    global files,tot,gap,nonzero
    m=d[base:base+size]
    if m[:4]!=b'\xcf\xfa\xed\xfe': return
    files+=1; n,sc=struct.unpack_from('<II',m,16); r=[(0,32+sc)]; o=32
    for _ in range(n):
        c,s=struct.unpack_from('<II',m,o); cmds[c]+=1
        if c==0x19:
            ns=struct.unpack_from('<I',m,o+64)[0]
            for i in range(ns):
                q=o+72+80*i; sz,off=struct.unpack_from('<QI',m,q+40); rel,nr,fl=struct.unpack_from('<III',m,q+56)
                if (fl&0xff) not in (1,0xc,0x12): r.append((off,off+sz))
                if nr: r.append((rel,rel+8*nr))
        elif c==2:
            so,ns,st,ss=struct.unpack_from('<IIII',m,o+8); r+=[(so,so+16*ns),(st,st+ss)]
        elif c==0xb:
            v=struct.unpack_from('<18I',m,o+8); r+=[(v[12],v[12]+4*v[13]),(v[6],v[6]+8*v[7]),(v[14],v[14]+8*v[15]),(v[16],v[16]+8*v[17])]
        elif c in(0x22,0x80000022):
            v=struct.unpack_from('<10I',m,o+8); r+=[(v[i],v[i]+v[i+1]) for i in range(0,10,2)]
        elif c in LED:
            a,b=struct.unpack_from('<II',m,o+8); r.append((a,a+b))
        o+=s
    r=sorted(x for x in r if x[1]>x[0]); e=0; g=nz=0
    for a,b in r+[(len(m),len(m))]:
        if a>e:
            g+=a-e; nz+=(a-e)-m[e:a].count(0)
        e=max(e,b)
    tot+=len(m); gap+=g; nonzero+=nz; worst.append((nz,p))
for D in ('/bin','/sbin','/usr/bin','/usr/sbin','/usr/libexec'):
    for f in sorted(os.listdir(D)):
        p=D+'/'+f
        if os.path.islink(p) or not os.path.isfile(p): continue
        try: d=open(p,'rb').read()
        except OSError: continue
        try:
            if d[:4]==b'\xca\xfe\xba\xbe':
                for i in range(struct.unpack_from('>I',d,4)[0]):
                    _,_,off,sz,_=struct.unpack_from('>5I',d,8+20*i); one(d,off,sz,p+f'[{i}]')
            else: one(d,0,len(d),p)
        except struct.error as x: print('ERR',p,x)
print('slices',files,'bytes',tot,'uncovered',gap,'uncovered nonzero',nonzero)
print({hex(k):v for k,v in cmds.most_common()})
print(sorted(worst,reverse=True)[:6])
