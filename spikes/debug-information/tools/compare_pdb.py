"""Compare our counts and byte sizes with `llvm-pdbutil dump`."""
import re, subprocess, sys

ours_command, pdbutil, path = sys.argv[1:4]


def output(*command):
    return subprocess.run(command, capture_output=True, text=True, errors='replace').stdout


ours, llvm = {}, {}
for line in output(ours_command, path).splitlines():
    group, kind, count, size = line.split('\t')
    if group in ('type', 'id', 'module symbol'): ours[group, kind[5:]] = (int(count), int(size))
for group, option in (('type', '--type-stats'), ('id', '--id-stats')):
    for name, count, size in re.findall(r'^\s+(\S+):\s+([\d,]+) entries \(\s*([\d,]+) bytes', output(pdbutil, 'dump', option, path), re.M):
        if name != 'Total': llvm[group, name] = (int(count.replace(',', '')), int(size.replace(',', '')))
# Count the listing. The totals of --sym-stats are too high when a module has no stream (LLVM 22).
for name, size in re.findall(r'\| (S_\w+) \[size = (\d+)\]', output(pdbutil, 'dump', '--symbols', path)):
    count, total = llvm.get(('module symbol', name), (0, 0))
    llvm['module symbol', name] = (count + 1, total + int(size))
print(path.split('/')[-1], 'records', sum(c for c, _ in ours.values()), 'llvm', sum(c for c, _ in llvm.values()))
for key in sorted(ours.keys() | llvm.keys()):
    if ours.get(key) != llvm.get(key): print('  different', key, ours.get(key), llvm.get(key))
