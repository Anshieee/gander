//! Numbers that go to another place of the vector, or that change their size.
use icicle_vm::cpu::{Cpu, ValueSource};
use pcode::{Value, VarNode};


/// Takes a number of `size` bytes from a place that `choose` gives for each one of the result.
fn pick(size: usize, to: &mut [u8], choose: impl Fn(usize) -> Option<(usize, usize)>, from: [&[u8]; 2]) {
    for (i, to) in to.chunks_exact_mut(size).enumerate() {
        match choose(i) {
            Some((which, at)) => to.copy_from_slice(&from[which][at * size..][..size]),
            None => to.fill(0),
        }
    }
}

pub fn shuffle_bytes(a: &[u8], places: &[u8], _: u8, to: &mut [u8]) {
    pick(1, to, |i| (places[i] < 0x80).then(|| (0, usize::from(places[i]) % a.len())), [a, a]);
}

/// Two bits of the number for each one.
fn two_bits(number: u8, i: usize) -> usize {
    usize::from(number >> (2 * (i % 4)) & 3)
}
pub fn shuffle_16(a: &[u8], _: &[u8], number: u8, to: &mut [u8]) {
    pick(2, to, |i| Some((0, two_bits(number, i))), [a, a]);
}
pub fn shuffle_mmx(_: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
    shuffle_16(b, b, number, to);
}
pub fn shuffle_low_16(a: &[u8], _: &[u8], number: u8, to: &mut [u8]) {
    pick(2, to, |i| Some((0, if i < 4 { two_bits(number, i) } else { i })), [a, a]);
}
pub fn shuffle_high_16(a: &[u8], _: &[u8], number: u8, to: &mut [u8]) {
    pick(2, to, |i| Some((0, if i < 4 { i } else { 4 + two_bits(number, i) })), [a, a]);
}
pub fn shuffle_32(a: &[u8], _: &[u8], number: u8, to: &mut [u8]) {
    pick(4, to, |i| Some((0, two_bits(number, i))), [a, a]);
}
/// Two from each vector.
pub fn shuffle_two_32(a: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
    pick(4, to, |i| Some((i / 2, two_bits(number, i))), [a, b]);
}
pub fn shuffle_two_64(a: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
    pick(8, to, |i| Some((i, usize::from(number >> i & 1))), [a, b]);
}
/// The places come in a vector or in the number of the instruction.
pub fn permute_32(a: &[u8], places: &[u8], _: u8, to: &mut [u8]) {
    pick(4, to, |i| Some((0, if places.len() == 1 { two_bits(places[0], i) } else { usize::from(places[4 * i] & 3) })), [a, a]);
}
pub fn permute_64(a: &[u8], places: &[u8], _: u8, to: &mut [u8]) {
    pick(8, to, |i| Some((0, usize::from(if places.len() == 1 { places[0] >> i & 1 } else { places[8 * i] >> 1 & 1 }))), [a, a]);
}
pub fn repeat_first(a: &[u8], _: &[u8], _: u8, to: &mut [u8]) {
    pick(4, to, |i| Some((0, i & !1)), [a, a]);
}
pub fn repeat_second(a: &[u8], _: &[u8], _: u8, to: &mut [u8]) {
    pick(4, to, |i| Some((0, i | 1)), [a, a]);
}
pub fn high_64_of_both(a: &[u8], b: &[u8], _: u8, to: &mut [u8]) {
    pick(8, to, |i| Some((1 - i, 1)), [a, b]);
}
/// Only the numbers whose mask has its first bit.
pub fn masked_32(mask: &[u8], a: &[u8], _: u8, to: &mut [u8]) {
    pick(4, to, |i| (mask[4 * i + 3] >= 0x80).then_some((0, i)), [a, a]);
}
pub fn masked_64(mask: &[u8], a: &[u8], _: u8, to: &mut [u8]) {
    pick(8, to, |i| (mask[8 * i + 7] >= 0x80).then_some((0, i)), [a, a]);
}

macro_rules! insert {
    ($name:ident, $size:expr) => {
        pub fn $name(a: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
            let place = usize::from(number) % (16 / $size);
            pick($size, to, |i| Some(if i == place { (1, 0) } else { (0, i) }), [a, b]);
        }
    };
}
insert!(insert_8, 1);
insert!(insert_16, 2);
insert!(insert_32, 4);
insert!(insert_64, 8);
/// The number has the place in the second vector, the one in the result, and which ones are zero.
pub fn insert_and_clear(a: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
    let from = if b.len() == 4 { 0 } else { usize::from(number >> 6) };
    pick(4, to, |i| (number >> i & 1 == 0).then_some(if i == usize::from(number >> 4 & 3) { (1, from) } else { (0, i) }), [a, b]);
}
pub fn extract(a: &[u8], _: &[u8], number: u8, to: &mut [u8]) {
    to.fill(0);
    to[..4].copy_from_slice(&a[4 * usize::from(number & 3)..][..4]);
}

/// Some instructions of AVX take any number of 32 bytes. Their inputs come as parts of 16.
fn choose_from(cpu: &mut Cpu, to: VarNode, size: usize, from: &[u128], place: impl Fn(usize) -> Option<usize>) {
    let from: Vec<u8> = from.iter().flat_map(|part| part.to_le_bytes()).collect();
    let mut result = [0; 16];
    pick(size, &mut result, |i| place(i).map(|at| (0, at)), [&from, &from]);
    cpu.write_var(to, u128::from_le_bytes(result));
}
pub fn choose_32(cpu: &mut Cpu, to: VarNode, [places, low]: [Value; 2]) {
    let places = cpu.read::<u128>(places);
    let from = [cpu.read(low), cpu.args[0]];
    choose_from(cpu, to, 4, &from, |i| Some((places >> (32 * i)) as usize & 7));
}
pub fn choose_64(cpu: &mut Cpu, to: VarNode, [low, high]: [Value; 2]) {
    let number = cpu.args[0] as u8;
    let from = [cpu.read(low), cpu.read(high)];
    choose_from(cpu, to, 8, &from, |i| Some(two_bits(number, i)));
}
pub fn choose_half(cpu: &mut Cpu, to: VarNode, [low, high]: [Value; 2]) {
    let number = cpu.args[2] as usize;
    let from = [cpu.read(low), cpu.read(high), cpu.args[0], cpu.args[1]];
    choose_from(cpu, to, 16, &from, |_| (number & 8 == 0).then_some(number & 3));
}

macro_rules! mix {
    ($low:ident, $high:ident, $blend:ident, $size:expr) => {
        pub fn $low(a: &[u8], b: &[u8], _: u8, to: &mut [u8]) {
            pick($size, to, |i| Some((i % 2, i / 2)), [a, b]);
        }
        pub fn $high(a: &[u8], b: &[u8], _: u8, to: &mut [u8]) {
            pick($size, to, |i| Some((i % 2, (i + a.len() / $size) / 2)), [a, b]);
        }
        /// A bit of the number says which vector each one comes from.
        pub fn $blend(a: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
            pick($size, to, |i| Some((usize::from(number >> (i % 8) & 1), i)), [a, b]);
        }
    };
}
mix!(low_8, high_8, _blend_8, 1);
mix!(low_16, high_16, blend_16, 2);
mix!(low_32, high_32, blend_32, 4);
mix!(low_64, high_64, blend_64, 8);

pub fn move_left(a: &[u8], _: &[u8], number: u8, to: &mut [u8]) {
    pick(1, to, |i| i.checked_sub(number.into()).map(|at| (0, at)), [a, a]);
}
pub fn move_right(a: &[u8], _: &[u8], number: u8, to: &mut [u8]) {
    pick(1, to, |i| (i + usize::from(number) < a.len()).then(|| (0, i + usize::from(number))), [a, a]);
}
/// The second vector and then the first one, from a byte on.
pub fn align(a: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
    let size = a.len();
    pick(1, to, |i| {
        let at = i + usize::from(number);
        (at < 2 * size).then(|| if at < size { (1, at) } else { (0, at - size) })
    }, [a, b]);
}

/// Makes the numbers smaller. One that does not fit is the nearest that does.
macro_rules! pack {
    ($name:ident, $from:ty, $kind:ty) => {
        pub fn $name(a: &[u8], b: &[u8], _: u8, to: &mut [u8]) {
            const SIZE: usize = size_of::<$from>();
            for (from, to) in a.chunks_exact(SIZE).chain(b.chunks_exact(SIZE)).zip(to.chunks_exact_mut(SIZE / 2)) {
                let number = <$from>::from_le_bytes(from.try_into().unwrap()).clamp(<$kind>::MIN.into(), <$kind>::MAX.into()) as $kind;
                to.copy_from_slice(&number.to_le_bytes());
            }
        }
    };
}
pack!(pack_i16_i8, i16, i8);
pack!(pack_i16_u8, i16, u8);
pack!(pack_i32_i16, i32, i16);
pack!(pack_i32_u16, i32, u16);

/// Makes the first numbers larger.
macro_rules! widen {
    ($name:ident, $from:ty, $kind:ty) => {
        pub fn $name(a: &[u8], _: &[u8], _: u8, to: &mut [u8]) {
            for (from, to) in a.chunks_exact(size_of::<$from>()).zip(to.chunks_exact_mut(size_of::<$kind>())) {
                to.copy_from_slice(&<$kind>::from(<$from>::from_le_bytes(from.try_into().unwrap())).to_le_bytes());
            }
        }
    };
}
widen!(widen_i8_i16, i8, i16);
widen!(widen_i8_i32, i8, i32);
widen!(widen_i8_i64, i8, i64);
widen!(widen_i16_i32, i16, i32);
widen!(widen_i16_i64, i16, i64);
widen!(widen_i32_i64, i32, i64);
widen!(widen_u8_u16, u8, u16);
widen!(widen_u8_u32, u8, u32);
widen!(widen_u8_u64, u8, u64);
widen!(widen_u16_u32, u16, u32);
widen!(widen_u16_u64, u16, u64);
widen!(widen_u32_u64, u32, u64);

/// The first bit of each number, together in one.
fn signs(size: usize, a: &[u8], to: &mut [u8]) {
    let bits: u32 = a.chunks_exact(size).enumerate().map(|(i, number)| u32::from(number[size - 1] >> 7) << i).sum();
    to.fill(0);
    to[..4].copy_from_slice(&bits.to_le_bytes());
}
pub fn signs_8(a: &[u8], _: &[u8], _: u8, to: &mut [u8]) {
    signs(1, a, to);
}
pub fn signs_32(a: &[u8], _: &[u8], _: u8, to: &mut [u8]) {
    signs(4, a, to);
}
pub fn signs_64(a: &[u8], _: &[u8], _: u8, to: &mut [u8]) {
    signs(8, a, to);
}

/// The smallest number of 16 bits, and its place.
pub fn smallest(a: &[u8], _: &[u8], _: u8, to: &mut [u8]) {
    let (place, number) = a.chunks_exact(2).map(|number| u16::from_le_bytes([number[0], number[1]])).enumerate().min_by_key(|(_, number)| *number).unwrap();
    to.fill(0);
    to[..2].copy_from_slice(&number.to_le_bytes());
    to[2] = place as u8;
}

/// How different four bytes of the second vector are from each four together of the first.
pub fn differences(a: &[u8], b: &[u8], number: u8, to: &mut [u8]) {
    let (from, with) = (usize::from(number >> 2 & 1) * 4, usize::from(number & 3) * 4);
    for (i, to) in to.chunks_exact_mut(2).enumerate() {
        let sum: u16 = (0..4).map(|k| u16::from(a[from + i + k].abs_diff(b[with + k]))).sum();
        to.copy_from_slice(&sum.to_le_bytes());
    }
}

pub fn copy(a: &[u8], _: &[u8], _: u8, to: &mut [u8]) {
    to.copy_from_slice(a);
}
pub fn take_second(_: &[u8], b: &[u8], _: u8, to: &mut [u8]) {
    to.copy_from_slice(b);
}

/// The first bit of each number of the third input says which vector it comes from.
fn blend_by(cpu: &mut Cpu, to: VarNode, args: [Value; 2], size: usize) {
    let mask = cpu.args[0].to_le_bytes();
    let [a, b]: [[u8; 16]; 2] = args.map(|arg| cpu.read::<u128>(arg).to_le_bytes());
    let result = std::array::from_fn(|i| if mask[i / size * size + size - 1] & 0x80 == 0 { a[i] } else { b[i] });
    cpu.write_var(to, u128::from_le_bytes(result));
}
pub fn blend_by_8(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    blend_by(cpu, to, args, 1);
}
pub fn blend_by_32(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    blend_by(cpu, to, args, 4);
}
pub fn blend_by_64(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    blend_by(cpu, to, args, 8);
}
