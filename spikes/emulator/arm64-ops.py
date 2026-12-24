# PROTOTYPE. Writes ops.S: one function for each instruction, the same for macOS and Linux.
# Each reads v0, v1 and v2 from the buffer, runs one instruction, and stores v2 and x3.
ops = []
for t, n in (("16b", 16), ("8b", 8)):
    ops += [f"ext v2.{t}, v0.{t}, v1.{t}, #{i}" for i in range(0, n, 3)]
    ops += [f"rev16 v2.{t}, v0.{t}", f"rev32 v2.{t}, v0.{t}", f"rev64 v2.{t}, v0.{t}"]
for t in ("8h", "4h"): ops += [f"rev32 v2.{t}, v0.{t}", f"rev64 v2.{t}, v0.{t}"]
for t in ("4s", "2s"): ops += [f"rev64 v2.{t}, v0.{t}"]
for w, t in (("8h", "8b"), ("4s", "4h"), ("2d", "2s")): ops += [f"{o} v2.{w}, v0.{t}, v1.{t}" for o in ("umull", "smull")]
for t, bits in (("16b", 8), ("8h", 16), ("4s", 32), ("2d", 64)):
    ops += [f"{o} v2.{t}, v0.{t}, v1.{t}" for o in ("ushl", "sshl")]
    ops += [f"sri v2.{t}, v0.{t}, #{s}" for s in (1, bits // 2, bits)]
ops += ["ucvtf d2, d0", "ucvtf s2, s0"]
ops += ["ldaddal x1, x3, [x0]", "ldar x3, [x0]", "stlr x1, [x0]", "swpal w1, w3, [x0]", "casal x1, x3, [x0]", "ldclral x1, x3, [x0]"]
for o in ("fadd d2, d0, d1", "fmov d2, d0", "fmov d2, x1", "add v2.8b, v0.8b, v1.8b", "and v2.8b, v0.8b, v1.8b", "cmeq v2.8b, v0.8b, v1.8b", "add d2, d0, d1", "ldr d2, [x0]", "ldr s2, [x0]", "movi v2.2s, #1", "scvtf d2, x1", "ucvtf d2, x1", "dup v2.2s, w1", "zip1 v2.8b, v0.8b, v1.8b", "cnt v2.8b, v0.8b", "xtn v2.8b, v0.8h", "uaddlv h2, v0.8b"): ops.append(o)
# These must stop the emulator, because their meaning is not clear from p-code.
refused = ["ushl d2, d0, d1", "ushl v2.2s, v0.2s, v1.2s", "sri d2, d0, #4", "ucvtf v2.4s, v0.4s", "ucvtf d2, d0, #4"]
out = [".text", ".p2align 2", "#ifdef __APPLE__", "#define N(x) _##x", "#else", ".arch armv8.1-a", "#define N(x) x", "#endif"]
for i, op in enumerate(ops + refused):
    out += [f".globl N(op_{i})", f"N(op_{i}):", "ldp q0, q1, [x0]", "ldr q2, [x0, #32]", "ldr x1, [x0, #48]", "mov x3, #0", op, "str q2, [x0, #32]", "str x3, [x0, #56]", "ret"]
out += [".globl N(table)", "N(table):"] + [f"b N(op_{i})" for i in range(len(ops))]
open("build/ops.S", "w").write("\n".join(out) + "\n")
open("build/ops.txt", "w").write("\n".join(ops) + "\n--\n" + "\n".join(refused) + "\n")
