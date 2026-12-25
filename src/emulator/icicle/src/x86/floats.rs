//! Numbers with a point.
use icicle_vm::cpu::{Cpu, ValueSource};
use pcode::{Value, VarNode};

use super::integers::each;

/// The result when it is not a number: the first input that is not one, or the one that the processor makes, which is negative.
macro_rules! or_nan {
    ($kind:ty, $result:expr, $a:expr, $b:expr) => {{
        let result = $result;
        let quiet = |number: $kind| <$kind>::from_bits(number.to_bits() | <$kind>::NAN.to_bits());
        if !result.is_nan() { result } else if $a.is_nan() { quiet($a) } else if $b.is_nan() { quiet($b) } else { -<$kind>::NAN.abs() }
    }};
}

macro_rules! both {
    ($name32:ident, $name64:ident, |$a:ident, $b:ident| $result:expr) => {
        each!($name32, f32, |$a, $b| { or_nan!(f32, $result, $a, $b) });
        each!($name64, f64, |$a, $b| { or_nan!(f64, $result, $a, $b) });
    };
}
both!(add_32, add_64, |a, b| a + b);
both!(sub_32, sub_64, |a, b| a - b);
both!(divide_32, divide_64, |a, b| a / b);
both!(root_32, root_64, |a, b| if b.is_nan() { a } else { a.sqrt() });
// They give the second one when nobody can say which is smaller.
each!(min_32, f32, |a, b| if a < b { a } else { b });
each!(min_64, f64, |a, b| if a < b { a } else { b });
each!(max_32, f32, |a, b| if a > b { a } else { b });
each!(max_64, f64, |a, b| if a > b { a } else { b });
// A processor gives only the first 12 bits right, and each model other ones.
each!(inverse, f32, |a, _b| 1.0 / a);
each!(inverse_root, f32, |a, _b| 1.0 / a.sqrt());

/// One number of each two that are together, first those of the first vector.
macro_rules! pairs {
    ($name:ident, $kind:ty, |$a:ident, $b:ident| $result:expr) => {
        pub fn $name(first: &[u8], second: &[u8], _: u8, to: &mut [u8]) {
            const SIZE: usize = size_of::<$kind>();
            for (pair, to) in first.chunks_exact(2 * SIZE).chain(second.chunks_exact(2 * SIZE)).zip(to.chunks_exact_mut(SIZE)) {
                let ($a, $b) = (<$kind>::from_le_bytes(pair[..SIZE].try_into().unwrap()), <$kind>::from_le_bytes(pair[SIZE..].try_into().unwrap()));
                to.copy_from_slice(&or_nan!($kind, $result, $a, $b).to_le_bytes());
            }
        }
    };
}
pairs!(add_pairs_32, f32, |a, b| a + b);
pairs!(sub_pairs_32, f32, |a, b| a - b);
pairs!(sub_pairs_64, f64, |a, b| a - b);

/// `a * b + c`, and the result loses bits only once. The last argument says to negate the product, and `c`.
pub fn multiply_add(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let [c, negated, ..] = cpu.args;
    macro_rules! calculate {
        ($kind:ty, $bits:ty) => {{
            let [a, b] = args.map(|arg| <$kind>::from_bits(cpu.read(arg)));
            let c = <$kind>::from_bits(c as $bits);
            let result = (if negated & 1 == 0 { a } else { -a }).mul_add(b, if negated & 2 == 0 { c } else { -c });
            let result = if c.is_nan() && !a.is_nan() && !b.is_nan() { c } else { or_nan!($kind, result, a, b) };
            cpu.write_var(to, result.to_bits());
        }};
    }
    if to.size == 4 { calculate!(f32, u32) } else { calculate!(f64, u64) }
}

/// When each comparison is true: 1 for less, 2 for equal, 4 for greater, and 8 when one of them is not a number.
const TRUE_FOR: [u8; 16] = [2, 1, 3, 8, 13, 14, 12, 7, 10, 9, 11, 0, 5, 6, 4, 15];

macro_rules! with_number {
    ($compare:ident, $round:ident, $dot:ident, $step:ident, $kind:ty) => {
        pub fn $compare(first: &[u8], second: &[u8], number: u8, to: &mut [u8]) {
            const SIZE: usize = size_of::<$kind>();
            for ((a, b), to) in first.chunks_exact(SIZE).zip(second.chunks_exact(SIZE)).zip(to.chunks_exact_mut(SIZE)) {
                let (a, b) = (<$kind>::from_le_bytes(a.try_into().unwrap()), <$kind>::from_le_bytes(b.try_into().unwrap()));
                let relation = a.partial_cmp(&b).map_or(8, |order| 1 << (order as i8 + 1));
                to.fill(if TRUE_FOR[usize::from(number & 15)] & relation != 0 { 0xff } else { 0 });
            }
        }
        pub fn $round(first: &[u8], _: &[u8], number: u8, to: &mut [u8]) {
            const SIZE: usize = size_of::<$kind>();
            for (a, to) in first.chunks_exact(SIZE).zip(to.chunks_exact_mut(SIZE)) {
                let a = <$kind>::from_le_bytes(a.try_into().unwrap());
                let result = match number & 7 { 1 => a.floor(), 2 => a.ceil(), 3 => a.trunc(), _ => a.round_ties_even() };
                to.copy_from_slice(&or_nan!($kind, result, a, a).to_le_bytes());
            }
        }
        /// The high bits of the number say what to multiply, and the low ones where the sum goes.
        pub fn $dot(first: &[u8], second: &[u8], number: u8, to: &mut [u8]) {
            const SIZE: usize = size_of::<$kind>();
            let products: Vec<$kind> = first.chunks_exact(SIZE).zip(second.chunks_exact(SIZE)).enumerate().map(|(i, (a, b))| (
                if number >> (4 + i) & 1 == 0 { 0.0 } else { <$kind>::from_le_bytes(a.try_into().unwrap()) * <$kind>::from_le_bytes(b.try_into().unwrap()) }
            )).collect();
            let sum = products.chunks(2).map(|pair| pair[0] + pair[1]).reduce(|a, b| a + b).unwrap();
            for (i, to) in to.chunks_exact_mut(SIZE).enumerate() {
                to.copy_from_slice(&if number >> i & 1 == 0 { 0.0 } else { sum }.to_le_bytes());
            }
        }
        /// Subtracts the numbers at even places, and adds the others.
        pub fn $step(first: &[u8], second: &[u8], _: u8, to: &mut [u8]) {
            const SIZE: usize = size_of::<$kind>();
            for (i, ((a, b), to)) in first.chunks_exact(SIZE).zip(second.chunks_exact(SIZE)).zip(to.chunks_exact_mut(SIZE)).enumerate() {
                let (a, b) = (<$kind>::from_le_bytes(a.try_into().unwrap()), <$kind>::from_le_bytes(b.try_into().unwrap()));
                to.copy_from_slice(&or_nan!($kind, if i % 2 == 0 { a - b } else { a + b }, a, b).to_le_bytes());
            }
        }
    };
}
with_number!(compare_32, round_32, dot_32, sub_add_32, f32);
with_number!(compare_64, round_64, dot_64, sub_add_64, f64);

/// Changes the kind of the first numbers. The rest of the result is zeros.
macro_rules! convert {
    ($name:ident, $from:ty, $kind:ty, |$a:ident| $result:expr) => {
        pub fn $name(first: &[u8], _: &[u8], _: u8, to: &mut [u8]) {
            to.fill(0);
            for (a, to) in first.chunks_exact(size_of::<$from>()).zip(to.chunks_exact_mut(size_of::<$kind>())) {
                let $a = <$from>::from_le_bytes(a.try_into().unwrap());
                let result: $kind = $result;
                to.copy_from_slice(&result.to_le_bytes());
            }
        }
    };
}
convert!(i32_to_f32, i32, f32, |a| a as f32);
convert!(i32_to_f64, i32, f64, |a| a.into());
convert!(f32_to_f64, f32, f64, |a| a.into());
convert!(f64_to_f32, f64, f32, |a| a as f32);
convert!(f32_to_i32, f32, i32, |a| fit(f64::from(a).round_ties_even(), 4) as i32);
convert!(f64_to_i32, f64, i32, |a| fit(a.round_ties_even(), 4) as i32);

/// The whole part. Icicle gives the nearest number when it does not fit, and a processor always gives the smallest one.
fn fit(number: f64, size: u8) -> i64 {
    let end = 2_f64.powi(8 * i32::from(size) - 1);
    let whole = number.trunc();
    if whole >= -end && whole < end { whole as i64 } else { -end as i64 }
}

pub fn truncate(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let number = match args[0].size() {
        4 => f32::from_bits(cpu.read(args[0])).into(),
        _ => f64::from_bits(cpu.read(args[0])),
    };
    let result = fit(number, to.size);
    match to.size {
        4 => cpu.write_var(to, result as u32),
        _ => cpu.write_var(to, result as u64),
    }
}

/// The same with the second input, which is the one that has the number when only the first place changes.
pub fn round_first_32(_: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
    round_32(b, b, number, to);
}
pub fn round_first_64(_: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
    round_64(b, b, number, to);
}
pub fn inverse_first(_: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
    inverse(b, b, number, to);
}
pub fn inverse_root_first(_: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
    inverse_root(b, b, number, to);
}
