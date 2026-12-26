"""Writes a session that relay.c accepts: solution.py <output> <seed>"""
import sys

M = 0xFFFFFFFF
seed = int(sys.argv[2], 0)
key = [((seed >> i % 4 * 8) * 31 + i * 73 + 11) & 255 for i in range(16)]


def checksum(data):
    value = seed & 0xFFFF
    for byte in data:
        value ^= byte << 8
        for _ in range(8):
            value = (value << 1 ^ (0x8005 ^ seed & 0x0FF0) if value & 0x8000 else value << 1) & 0xFFFF
    return value


def mixed(value, data):
    for i, byte in enumerate(data):
        value ^= byte + key[i & 15]
        value = ((value << 11 | value >> 21) & M) * 0x9E3779B1 & M
        value ^= value >> 15
    return value


out, sequence = bytearray(), 0


def send(kind, body):
    global sequence
    frame = bytes([kind, sequence, len(body)]) + body
    out.extend(frame + checksum(frame).to_bytes(2, "little"))
    sequence = (sequence * 5 + 3) & 255


nonce = mixed(seed, b"abcd")
send(1, b"\3abcd")
want = mixed(nonce ^ 0xA5A5A5A5, b"user")
send(2, want.to_bytes(4, "little") + b"user")
sums = [0] * 8
for channel in (1, 2, 3):
    send(3, bytes([channel, 0, 1]))
for channel in (1, 2):
    if sequence & 1:
        send(99, b"")  # an unknown message changes whose turn it is
    sums[channel] = mixed(channel, b"data")
    send(4, bytes([channel]) + b"data")
for a, b in ((0, 1), (1, 2), (2, 3)):
    send(6, bytes([a, b]))
send(0x5E, (sums[seed >> 5 & 7] ^ nonce ^ want).to_bytes(4, "little"))
open(sys.argv[1], "wb").write(out)
