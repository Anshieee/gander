//! The processor that `cpuid` says there is: one with SSE4.2 and AES, and without AVX.
//! A program that chooses the best function for the processor then takes one of 16 bytes, which runs faster here than one of 32.
use icicle_vm::cpu::{Cpu, ValueSource};
use pcode::{Value, VarNode};

const HIGHEST: u32 = 7;
const HIGHEST_EXTENDED: u32 = 0x8000_0001;

/// Of leaf 1, in ECX.
const SSE3: u32 = 1 << 0;
const PCLMUL: u32 = 1 << 1;
const SSSE3: u32 = 1 << 9;
const CMPXCHG16B: u32 = 1 << 13;
const SSE4_1: u32 = 1 << 19;
const SSE4_2: u32 = 1 << 20;
const POPCNT: u32 = 1 << 23;
const AES: u32 = 1 << 25;
/// Of leaf 1, in EDX.
const FPU: u32 = 1 << 0;
const TSC: u32 = 1 << 4;
const CMPXCHG8B: u32 = 1 << 8;
const CMOV: u32 = 1 << 15;
const MMX: u32 = 1 << 23;
const FXSAVE: u32 = 1 << 24;
const SSE: u32 = 1 << 25;
const SSE2: u32 = 1 << 26;
/// Of the first extended leaf.
const LAHF: u32 = 1 << 0;
const SYSCALL: u32 = 1 << 11;
const NO_EXECUTE: u32 = 1 << 20;
const LONG_MODE: u32 = 1 << 29;

/// EAX, EBX, ECX and EDX.
fn answer(leaf: u32) -> [u32; 4] {
    let name = |at: usize| u32::from_le_bytes(b"GenuntelineI"[at..at + 4].try_into().unwrap());
    match leaf {
        0 => [HIGHEST, name(0), name(4), name(8)],
        // The family, the model and the stepping of an i7-9750H.
        1 => [
            0x906ea,
            0,
            SSE3 | PCLMUL | SSSE3 | CMPXCHG16B | SSE4_1 | SSE4_2 | POPCNT | AES,
            FPU | TSC | CMPXCHG8B | CMOV | MMX | FXSAVE | SSE | SSE2,
        ],
        // Nothing about the caches. The first byte says that asking once is enough.
        2 => [1, 0, 0, 0],
        0x8000_0000 => [HIGHEST_EXTENDED, 0, 0, 0],
        0x8000_0001 => [0, 0, LAHF, SYSCALL | NO_EXECUTE | LONG_MODE],
        _ => [0; 4],
    }
}

/// The description of the instruction wants EDX before ECX.
pub fn describe(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let [a, b, c, d] = answer(cpu.read(args[0]));
    for (at, part) in (0..).step_by(4).zip([a, b, d, c]) {
        cpu.write_var(to.slice(at, 4), part);
    }
}
