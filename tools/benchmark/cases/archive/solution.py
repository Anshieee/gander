"""Unpacks a file of archive.go: solution.py <packed> <output> <seed>"""
import sys

packed, output, seed = open(sys.argv[1], "rb").read(), sys.argv[2], int(sys.argv[3], 0)
size = int.from_bytes(packed[4:8], "big") ^ seed
total = int.from_bytes(packed[8:12], "little")
state = (total ^ size * 0x9E3779B9 & 0xFFFFFFFF) | 1
body = bytearray(packed[12:])
for i in range(len(body)):
    state ^= state << 13 & 0xFFFFFFFF
    state ^= state >> 17
    state ^= state << 5 & 0xFFFFFFFF
    body[i] ^= state >> 11 & 255
bits = (byte >> 7 - i & 1 for byte in body for i in range(8))


def number():
    more = next(bits)
    value = sum(next(bits) << i for i in range(3))
    return value + (number() + 1 << 3) if more else value


order = [(i * (seed | 1) + (seed >> 8)) & 255 for i in range(256)]
out, before = bytearray(), 1
while len(out) < size:
    if not next(bits):
        at = number()
        out.append(order[at])
        order.insert(at // 2, order.pop(at))
        continue
    if next(bits):
        count = number() + 4
    else:
        count = number() + 5
        before = number() + 1
    for _ in range(count):
        out.append(out[-before])
open(output, "wb").write(out)
