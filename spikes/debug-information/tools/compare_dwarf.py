"""Compare the number of entries and attributes of each kind with `llvm-dwarfdump --debug-info`."""
import collections, re, subprocess, sys

ours_command, dwarfdump, path = sys.argv[1:4]
ours, llvm = collections.Counter(), collections.Counter()
for line in subprocess.run([ours_command, path], capture_output=True, text=True).stdout.splitlines():
    group, kind, count, _ = line.split('\t')
    if group in ('entry', 'attribute'): ours[kind] += int(count)
with subprocess.Popen([dwarfdump, '--debug-info', path], stdout=subprocess.PIPE, text=True, errors='replace') as process:
    for line in process.stdout:
        match = re.match(r'(?:0x[0-9a-f]+: +|\s+)(DW_(?:TAG|AT)_\S+)', line)
        if match: llvm[match[1]] += 1
print(path.split('/')[-1], 'ours', sum(ours.values()), 'llvm', sum(llvm.values()))
# A kind that only one side can name shows up twice, with the same count.
for kind in sorted(ours | llvm):
    if ours[kind] != llvm[kind]: print('  different', kind, ours[kind], llvm[kind])
