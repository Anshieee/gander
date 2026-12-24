"""Change one value at a time and show which counts change. Bytes must be lost with a message, never in silence."""
import re, struct, subprocess, sys
command, pdb, elf, out = sys.argv[1:5]


def show(title, original, position, new):
    data = bytearray(original); data[position:position + len(new)] = new
    open(out, 'wb').write(data)
    run = lambda path: set(subprocess.run([command, path], capture_output=True, text=True).stdout.splitlines())
    before, after = run(pdb if original is pdb_data else elf), run(out)
    result = [l for l in sorted(after - before) if re.match('not decoded|stopped|failed|error|.*unknown|.*7777|.*\\?\\?', l)]
    print(f'{title}\n    lines changed: {len(after - before)}\n    ' + '\n    '.join(l.replace('\t', ' | ') for l in result[:6]))


pdb_data, elf_data = open(pdb, 'rb').read(), open(elf, 'rb').read()
symbol = re.search(rb'..\x3e\x11....\x01\x00this\x00', pdb_data, re.S).start()   # S_LOCAL "this"
show('PDB: unknown symbol kind', pdb_data, symbol + 2, b'\x77\x77')
show('PDB: symbol length 0', pdb_data, symbol, b'\0\0')
field = re.search(rb'\x02\x15\x03\x00\x01\x00Green\x00', pdb_data).start()   # LF_ENUMERATE "Green"
show('PDB: unknown field kind', pdb_data, field, b'\x77\x77')

headers, = struct.unpack_from('<Q', elf_data, 40); size, count, names = struct.unpack_from('<HHH', elf_data, 58)
sections = [struct.unpack_from('<IIQQQQ', elf_data, headers + i * size) for i in range(count)]
abbrev = next(s[4] for s in sections if elf_data[sections[names][4] + s[0]:].startswith(b'.debug_abbrev\0'))
# The first abbreviation: code, tag, has children, then pairs of attribute and form.
print('    first abbreviation:', elf_data[abbrev:abbrev + 9].hex(' '))
show('DWARF: unknown tag', elf_data, abbrev + 1, b'\x7f')
show('DWARF: unknown attribute', elf_data, abbrev + 3, b'\x04')
show('DWARF: unknown form', elf_data, abbrev + 4, b'\x7f')
