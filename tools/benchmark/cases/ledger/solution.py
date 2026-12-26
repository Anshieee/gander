"""Shows that the case can be solved. It has the seed, that an agent has to find in the programs: solution.py <old> <new> <seed>"""
import sys

old, new, seed = open(sys.argv[1], "rb").read(), sys.argv[2], int(sys.argv[3])
at = 4


def fixed(size):
    global at
    at += size
    return int.from_bytes(old[at - size:at], "little")


def number():
    value = shift = 0
    while True:
        one = fixed(1)
        value |= (one & 127) << shift
        shift += 7
        if one < 128:
            return value


def text(key):
    out = bytearray()
    for _ in range(number()):
        out.append(fixed(1) ^ key & 255)
        key = key * 5 + 1 + seed % 200 * 2 & 0xffffffff
    return bytes(out)


entries, key = [], seed % 251
for _ in range(fixed(4)):
    first, cents = fixed(4), number()
    category, note = text(key), text(key + 7)
    entries.append((first >> 1, first & 1, cents >> 1 ^ -(cents & 1), category, note))
    key = key + len(note) & 255


def put(value):
    out = bytearray()
    while value > 127:
        out.append(value & 127 | 128)
        value >>= 7
    return bytes(out + bytes([value]))


def signed(value):
    return put(value << 1 if value >= 0 else (-value << 1) - 1)


def check(data):
    total = 0x811c9dc5 ^ seed
    for one in data:
        total = (total ^ one) * 0x01000193 & 0xffffffff
    return (total ^ total >> 15).to_bytes(4, "little")


names = sorted({entry[3] for entry in entries})
out = b"LDG2" + put(len(names)) + b"".join(put(len(name)) + name for name in names) + put(len(entries))
before, block = dict.fromkeys(names, 0), 5 + seed % 7
for start in range(0, len(entries), block):
    part, day, note, body = entries[start:start + block], 0, b"", b""
    for entry in part:
        body += signed(entry[0] - day)
        day = entry[0]
    body += b"".join(put(names.index(entry[3])) for entry in part)
    for entry in part:
        body += signed(entry[2] - before[entry[3]])
        before[entry[3]] = entry[2]
    body += sum(entry[1] << i for i, entry in enumerate(part)).to_bytes(2, "little")
    for entry in part:
        same = 0
        while same < min(len(note), len(entry[4])) and note[same] == entry[4][same]:
            same += 1
        body += put(same) + put(len(entry[4]) - same) + entry[4][same:]
        note = entry[4]
    out += put(len(body)) + body + check(body)
open(new, "wb").write(out + check(out))
