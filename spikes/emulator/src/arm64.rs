// PROTOTYPE. ARM64 operations that Icicle does not have. They are added from outside, with no
// change to Icicle. An operation that we cannot tell apart from another one stays missing: the
// emulator then stops, which is better than a wrong result.

use icicle_vm::cpu::{exec::helpers::PcodeOpHelper, Cpu, ExceptionCode, ValueSource};
use pcode::{Value, VarNode};

pub const HELPERS: &[(&str, PcodeOpHelper)] = &[
    ("LOAcquire", no_effect),
    ("LORelease", no_effect),
    ("NEON_ext", ext),
    ("NEON_rev16", |cpu, dst, args| reverse(cpu, dst, args, 2)),
    ("NEON_rev32", |cpu, dst, args| reverse(cpu, dst, args, 4)),
    ("NEON_rev64", |cpu, dst, args| reverse(cpu, dst, args, 8)),
    ("NEON_ucvtf", unsigned_to_float),
    ("NEON_uaddlv", add_all),
    ("NEON_umull", widening_multiply),
    ("NEON_ushl", |cpu, dst, args| shift_by_register(cpu, dst, args, false)),
    ("NEON_sshl", |cpu, dst, args| shift_by_register(cpu, dst, args, true)),
    ("NEON_sri", shift_right_insert),
];

/// Memory order only matters with more than one thread.
fn no_effect(_: &mut Cpu, _: VarNode, _: [Value; 2]) {}

fn unsupported(cpu: &mut Cpu) {
    cpu.exception.code = ExceptionCode::UnimplementedOp as u32;
}

fn mask(bytes: u8) -> u128 {
    if bytes >= 16 { u128::MAX } else { (1 << (bytes as u32 * 8)) - 1 }
}

fn lane(value: u128, index: u8, size: u8) -> u128 {
    (value >> (index as u32 * size as u32 * 8)) & mask(size)
}

fn signed(value: u128, size: u8) -> i128 {
    let unused = 128 - size as u32 * 8;
    ((value << unused) as i128) >> unused
}

/// Builds a vector lane by lane.
fn lanes(count: u8, size: u8, f: impl Fn(u8) -> u128) -> u128 {
    (0..count).fold(0, |all, i| all | (f(i) & mask(size)) << (i as u32 * size as u32 * 8))
}

fn read(cpu: &mut Cpu, value: Value) -> u128 {
    cpu.read_dynamic(value).zxt()
}

/// A write to a small vector register also clears the rest of the 16 bytes. Ghidra's description
/// of these operations does not say so.
fn write_vector(cpu: &mut Cpu, dst: VarNode, value: u128) {
    cpu.write_var::<u128>(VarNode { size: 16, ..dst }, value & mask(dst.size));
}

/// NEON_ext(n, m, first byte, 1)
fn ext(cpu: &mut Cpu, dst: VarNode, args: [Value; 2]) {
    let (n, m, first) = (read(cpu, args[0]), read(cpu, args[1]), cpu.args[0] as u8);
    let size = dst.size;
    write_vector(cpu, dst, lanes(size, 1, |i| {
        let at = first + i;
        if at < size { lane(n, at, 1) } else { lane(m, at - size, 1) }
    }));
}

/// NEON_rev(n, element size): reverses the elements in each group of `group` bytes.
fn reverse(cpu: &mut Cpu, dst: VarNode, args: [Value; 2], group: u8) {
    let (n, size) = (read(cpu, args[0]), read(cpu, args[1]) as u8);
    let last = group / size - 1;
    write_vector(cpu, dst, lanes(dst.size / size, size, |i| lane(n, i ^ last, size)));
}

/// NEON_ucvtf(n) is the scalar form. The other forms all look the same from here: a second
/// argument can be the element size or the number of fraction bits.
fn unsigned_to_float(cpu: &mut Cpu, dst: VarNode, args: [Value; 2]) {
    if args[1] != Value::invalid() { return unsupported(cpu); }
    let n = read(cpu, args[0]) as u64;
    match dst.size {
        4 => write_vector(cpu, dst, (n as u32 as f32).to_bits() as u128),
        8 => write_vector(cpu, dst, (n as f64).to_bits() as u128),
        _ => unsupported(cpu),
    }
}

/// NEON_uaddlv(n, element size)
fn add_all(cpu: &mut Cpu, dst: VarNode, args: [Value; 2]) {
    let (n, size) = (read(cpu, args[0]), read(cpu, args[1]) as u8);
    let sum = (0..args[0].size() / size).map(|i| lane(n, i, size)).sum();
    write_vector(cpu, dst, sum);
}

/// NEON_umull(n, m, element size)
fn widening_multiply(cpu: &mut Cpu, dst: VarNode, args: [Value; 2]) {
    let (n, m, size) = (read(cpu, args[0]), read(cpu, args[1]), cpu.args[0] as u8);
    write_vector(cpu, dst, lanes(dst.size / (size * 2), size * 2, |i| lane(n, i, size) * lane(m, i, size)));
}

/// NEON_ushl(n, m, element size). The scalar form has no element size, and we cannot see that,
/// so 8-byte vectors are not supported.
fn shift_by_register(cpu: &mut Cpu, dst: VarNode, args: [Value; 2], is_signed: bool) {
    if dst.size != 16 { return unsupported(cpu); }
    let (n, m, size) = (read(cpu, args[0]), read(cpu, args[1]), cpu.args[0] as u8);
    write_vector(cpu, dst, lanes(16 / size, size, |i| {
        let value = if is_signed { signed(lane(n, i, size), size) } else { lane(n, i, size) as i128 };
        match lane(m, i, size) as u8 as i8 as i32 {
            left @ 0..=127 if left < size as i32 * 8 => (value << left) as u128,
            0..=127 => 0,
            right => (value >> -right.max(-127)) as u128,
        }
    }));
}

/// NEON_sri(d, n, shift, element size). 8-byte vectors have the same problem as in ushl.
fn shift_right_insert(cpu: &mut Cpu, dst: VarNode, args: [Value; 2]) {
    if dst.size != 16 { return unsupported(cpu); }
    let (d, n) = (read(cpu, args[0]), read(cpu, args[1]));
    let (shift, size) = (cpu.args[0] as u32, cpu.args[1] as u8);
    let inserted = mask(size) >> shift;
    write_vector(cpu, dst, lanes(16 / size, size, |i| (lane(d, i, size) & !inserted) | (lane(n, i, size) >> shift)));
}
