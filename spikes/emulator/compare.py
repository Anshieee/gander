# PROTOTYPE. python3 -I compare.py <expected> <got> [names of the operations]
import collections, sys
expected, got = (open(p).read().splitlines() for p in sys.argv[1:3])
bad = [i for i, line in enumerate(expected) if i >= len(got) or line != got[i]]
print(f"same {len(expected) - len(bad)} of {len(expected)}, got {len(got)} lines")
if len(sys.argv) > 3:
    names = open(sys.argv[3]).read().splitlines()
    for op, count in collections.Counter(int(expected[i].split()[0]) for i in bad).items(): print(f"  {count} wrong: {names[op]}")
