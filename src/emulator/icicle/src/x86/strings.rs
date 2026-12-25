//! The instructions of SSE4.2 that compare text.
use icicle_vm::cpu::{Cpu, ValueSource};
use pcode::{Value, VarNode};

struct Comparison {
    /// One bit for each letter of the second text.
    result: u32,
    count: u32,
    /// The first and the second text end inside of their 16 bytes.
    ends: [bool; 2],
    number: u8,
}

/// `lengths`: in registers. None: the texts end at a zero.
fn compare(texts: [u128; 2], lengths: Option<[i32; 2]>, number: u8) -> Comparison {
    let size = if number & 1 == 0 { 1 } else { 2 };
    let count = 16 / size;
    let letters = texts.map(|text| -> Vec<i32> {
        text.to_le_bytes().chunks(size as usize).map(|letter| match number & 3 {
            0 => letter[0].into(),
            1 => u16::from_le_bytes([letter[0], letter[1]]).into(),
            2 => (letter[0] as i8).into(),
            _ => i16::from_le_bytes([letter[0], letter[1]]).into(),
        }).collect()
    });
    let used: [usize; 2] = std::array::from_fn(|i| match lengths {
        Some(lengths) => lengths[i].unsigned_abs().min(count) as usize,
        None => letters[i].iter().position(|letter| *letter == 0).unwrap_or(count as usize),
    });
    let [a, b] = [&letters[0], &letters[1]];
    let matches = |at: usize| match number >> 2 & 3 {
        0 => at < used[1] && a[..used[0]].contains(&b[at]),
        1 => at < used[1] && a[..used[0]].chunks_exact(2).any(|range| b[at] >= range[0] && b[at] <= range[1]),
        2 => (at < used[0]) == (at < used[1]) && (at >= used[0] || a[at] == b[at]),
        _ => (0..used[0]).all(|i| at + i >= count as usize || (at + i < used[1] && a[i] == b[at + i])),
    };
    let mut result: u32 = (0..count as usize).map(|at| u32::from(matches(at)) << at).sum();
    let all = (1 << count) - 1;
    match number >> 4 & 3 {
        1 => result ^= all,
        3 => result ^= (1 << used[1]) - 1,
        _ => {}
    }
    Comparison { result, count, ends: used.map(|used| used < count as usize), number }
}

impl Comparison {
    fn place(&self) -> u32 {
        if self.result == 0 { self.count } else if self.number & 0x40 == 0 { self.result.trailing_zeros() } else { self.result.ilog2() }
    }

    fn mask(&self) -> u128 {
        if self.number & 0x40 == 0 {
            return self.result.into();
        }
        let bits = 128 / self.count;
        (0..self.count).filter(|i| self.result >> i & 1 == 1).map(|i| ((1_u128 << bits) - 1) << (i * bits)).sum()
    }

    /// The bits: CF, ZF, SF and OF.
    fn flags(&self) -> u8 {
        u8::from(self.result != 0) | u8::from(self.ends[1]) << 1 | u8::from(self.ends[0]) << 2 | (self.result as u8 & 1) << 3
    }
}

fn read(cpu: &Cpu, args: [Value; 2], has_lengths: bool) -> Comparison {
    let lengths = has_lengths.then(|| [cpu.args[1] as i32, cpu.args[2] as i32]);
    compare(args.map(|arg| cpu.read(arg)), lengths, cpu.args[0] as u8)
}

pub fn place(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let place = read(cpu, args, false).place();
    cpu.write_var(to, place);
}
pub fn place_with_lengths(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let place = read(cpu, args, true).place();
    cpu.write_var(to, place);
}
pub fn mask(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let mask = read(cpu, args, false).mask();
    cpu.write_var(to, mask);
}
pub fn mask_with_lengths(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let mask = read(cpu, args, true).mask();
    cpu.write_var(to, mask);
}
pub fn flags(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let flags = read(cpu, args, false).flags();
    cpu.write_var(to, flags);
}
pub fn flags_with_lengths(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let flags = read(cpu, args, true).flags();
    cpu.write_var(to, flags);
}

/// CRC-32C of one number more.
pub fn checksum(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let number: u64 = cpu.read_dynamic(args[1]).zxt();
    let sum: u64 = cpu.read_dynamic(args[0]).zxt();
    let mut sum = sum as u32;
    for byte in &number.to_le_bytes()[..args[1].size().into()] {
        sum ^= u32::from(*byte);
        for _ in 0..8 {
            sum = sum >> 1 ^ if sum & 1 != 0 { 0x82f6_3b78 } else { 0 };
        }
    }
    cpu.write_trunc(to, sum);
}
