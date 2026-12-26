"""Prints the serial of a name for serial.cpp: solution.py <name> <seed>"""
import sys

M, L = (1 << 64) - 1, 0xFFFFFFFF
seed = int(sys.argv[2], 0)
hashed = 0xCBF29CE484222325 ^ seed
for letter in sys.argv[1].encode():
    hashed = (hashed ^ letter) * 0x100000001B3 & M
hashed ^= hashed >> 29


def unswap(value, turn):
    for i in (2, 1, 0):
        low, high = value >> 32, value & L
        value = (high ^ (low * 0x85EBCA6B + i & L) ^ low >> 7 ^ turn) << 32 | low
    return value


def unfold(value, by):
    out = value
    for _ in range(64 // by + 1):
        out = value ^ out >> by
    return out


def untable(value, part):
    letters = list(range(256))
    for i in range(255, 0, -1):
        part = (part * 1664525 + 1013904223) & L
        j = (part >> 16) % (i + 1)
        letters[i], letters[j] = letters[j], letters[i]
    return sum(letters.index(value >> 8 * ((i * 3 + 1) % 8) & 255) << 8 * i for i in range(8))


def undo(value, part, whole, turn):
    kind = part % 5
    if kind == 0:
        bits = ((part >> 3) % 63 + 1 + turn) % 63 + 1
        return (value >> bits | value << 64 - bits) & M
    if kind == 1:
        return (value - turn) * pow((whole | 1) + 2 * turn, -1, 1 << 64) & M
    if kind == 2:
        return unfold(value, (part >> 4) % 29 + 17)
    return unswap(value, turn) if kind == 3 else untable(value, part)


steps, state = [], hashed
for turn in range(7):
    steps.append((state >> 33 & L, state, turn))
    state = (state * 6364136223846793005 + 1442695040888963407) & M
value = (hashed * 0xFF51AFD7ED558CCD ^ seed) & M
for step in reversed(steps):
    value = undo(value, *step)
check = (value ^ value >> 23 ^ value >> 41) * 0x2F1 & 1023
alphabet = "7QWERTY8UPASDFGH9JKLZXC2VBNM3456"
text = "".join(alphabet[value >> 5 * i & 31] for i in range(12, -1, -1)) + alphabet[check >> 5] + alphabet[check & 31]
print(text[:7] + "-" + text[7:])
