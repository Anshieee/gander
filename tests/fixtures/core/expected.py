# For gdb: writes the registers of each thread of a core dump, by their numbers.
import gdb, json

GENERAL = "rax rbx rcx rdx rsi rdi rbp rsp r8 r9 r10 r11 r12 r13 r14 r15 rip eflags".split()
whole = lambda value: int(value) & (2 ** 64 - 1)

threads = {}
for thread in gdb.selected_inferior().threads():
    thread.switch()
    frame = gdb.newest_frame()
    registers = {name: hex(whole(frame.read_register(name))) for name in GENERAL}
    for i in range(16):
        low, high = (frame.read_register(f"xmm{i}")["v2_int64"][part] for part in (0, 1))
        registers[f"xmm{i}"] = hex(whole(high) << 64 | whole(low))
    threads[thread.ptid[1]] = registers
with open("threads.json", "w") as file:
    json.dump(threads, file, indent=1)
