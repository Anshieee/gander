//! Numbers without a point, each one alone in its place of the vector.

/// Does the same with each number of two vectors.
macro_rules! each {
    ($name:ident, $kind:ty, |$a:ident, $b:ident| $result:expr) => {
        pub fn $name(first: &[u8], second: &[u8], _: u8, to: &mut [u8]) {
            const SIZE: usize = size_of::<$kind>();
            for ((a, b), to) in first.chunks_exact(SIZE).zip(second.chunks_exact(SIZE)).zip(to.chunks_exact_mut(SIZE)) {
                let ($a, $b) = (<$kind>::from_le_bytes(a.try_into().unwrap()), <$kind>::from_le_bytes(b.try_into().unwrap()));
                let result: $kind = $result;
                to.copy_from_slice(&result.to_le_bytes());
            }
        }
    };
}
pub(super) use each;

/// Shifts each number of the first vector. The count is the first 8 bytes of the second one, or the number in the instruction.
macro_rules! shift {
    ($name:ident, $kind:ty, |$a:ident, $count:ident| $result:expr, $too_much:expr) => {
        pub fn $name(first: &[u8], second: &[u8], _: u8, to: &mut [u8]) {
            const SIZE: usize = size_of::<$kind>();
            let mut count = [0; 8];
            let known = second.len().min(8);
            count[..known].copy_from_slice(&second[..known]);
            let count = u64::from_le_bytes(count);
            for (a, to) in first.chunks_exact(SIZE).zip(to.chunks_exact_mut(SIZE)) {
                let $a = <$kind>::from_le_bytes(a.try_into().unwrap());
                let result: $kind = if count < 8 * SIZE as u64 { let $count = count as u32; $result } else { $too_much };
                to.copy_from_slice(&result.to_le_bytes());
            }
        }
    };
}

/// Makes one number of each two that are together, first those of the first vector and then those of the second.
macro_rules! pairs {
    ($name:ident, $from:ty, $kind:ty, |$a:ident, $b:ident| $result:expr) => {
        pub fn $name(first: &[u8], second: &[u8], _: u8, to: &mut [u8]) {
            const SIZE: usize = size_of::<$from>();
            let both = first.chunks_exact(2 * SIZE).chain(second.chunks_exact(2 * SIZE));
            for (pair, to) in both.zip(to.chunks_exact_mut(size_of::<$kind>())) {
                let ($a, $b) = (<$from>::from_le_bytes(pair[..SIZE].try_into().unwrap()), <$from>::from_le_bytes(pair[SIZE..].try_into().unwrap()));
                let result: $kind = $result;
                to.copy_from_slice(&result.to_le_bytes());
            }
        }
    };
}

each!(add_u8, u8, |a, b| a.wrapping_add(b));
each!(add_u16, u16, |a, b| a.wrapping_add(b));
each!(add_u32, u32, |a, b| a.wrapping_add(b));
each!(add_u64, u64, |a, b| a.wrapping_add(b));
each!(sub_u8, u8, |a, b| a.wrapping_sub(b));
each!(sub_u16, u16, |a, b| a.wrapping_sub(b));
each!(sub_u32, u32, |a, b| a.wrapping_sub(b));
each!(sub_u64, u64, |a, b| a.wrapping_sub(b));
each!(add_until_i8, i8, |a, b| a.saturating_add(b));
each!(add_until_i16, i16, |a, b| a.saturating_add(b));
each!(add_until_u8, u8, |a, b| a.saturating_add(b));
each!(add_until_u16, u16, |a, b| a.saturating_add(b));
each!(sub_until_i8, i8, |a, b| a.saturating_sub(b));
each!(sub_until_i16, i16, |a, b| a.saturating_sub(b));
each!(sub_until_u8, u8, |a, b| a.saturating_sub(b));
each!(sub_until_u16, u16, |a, b| a.saturating_sub(b));
each!(average_u8, u8, |a, b| (u16::from(a) + u16::from(b)).div_ceil(2) as u8);
each!(average_u16, u16, |a, b| (u32::from(a) + u32::from(b)).div_ceil(2) as u16);
each!(and, u8, |a, b| a & b);
each!(and_not, u8, |a, b| !a & b);
each!(or, u8, |a, b| a | b);
each!(xor, u8, |a, b| a ^ b);
each!(equal_8, i8, |a, b| -i8::from(a == b));
each!(equal_16, i16, |a, b| -i16::from(a == b));
each!(equal_32, i32, |a, b| -i32::from(a == b));
each!(equal_64, i64, |a, b| -i64::from(a == b));
each!(greater_i8, i8, |a, b| -i8::from(a > b));
each!(greater_i16, i16, |a, b| -i16::from(a > b));
each!(greater_i32, i32, |a, b| -i32::from(a > b));
each!(greater_i64, i64, |a, b| -i64::from(a > b));
each!(max_i8, i8, |a, b| a.max(b));
each!(max_i16, i16, |a, b| a.max(b));
each!(max_i32, i32, |a, b| a.max(b));
each!(max_u8, u8, |a, b| a.max(b));
each!(max_u16, u16, |a, b| a.max(b));
each!(max_u32, u32, |a, b| a.max(b));
each!(min_i8, i8, |a, b| a.min(b));
each!(min_i16, i16, |a, b| a.min(b));
each!(min_i32, i32, |a, b| a.min(b));
each!(min_u8, u8, |a, b| a.min(b));
each!(min_u16, u16, |a, b| a.min(b));
each!(min_u32, u32, |a, b| a.min(b));
each!(abs_8, i8, |a, _b| a.wrapping_abs());
each!(abs_16, i16, |a, _b| a.wrapping_abs());
each!(abs_32, i32, |a, _b| a.wrapping_abs());
each!(sign_8, i8, |a, b| if b < 0 { a.wrapping_neg() } else if b == 0 { 0 } else { a });
each!(sign_16, i16, |a, b| if b < 0 { a.wrapping_neg() } else if b == 0 { 0 } else { a });
each!(sign_32, i32, |a, b| if b < 0 { a.wrapping_neg() } else if b == 0 { 0 } else { a });
each!(multiply_16, i16, |a, b| a.wrapping_mul(b));
each!(multiply_32, i32, |a, b| a.wrapping_mul(b));
each!(multiply_high_i16, i16, |a, b| ((i32::from(a) * i32::from(b)) >> 16) as i16);
each!(multiply_high_u16, u16, |a, b| ((u32::from(a) * u32::from(b)) >> 16) as u16);
each!(multiply_rounded, i16, |a, b| (((i32::from(a) * i32::from(b) >> 14) + 1) >> 1) as i16);
each!(multiply_low_i32, i64, |a, b| i64::from(a as i32) * i64::from(b as i32));
each!(multiply_low_u32, u64, |a, b| u64::from(a as u32) * u64::from(b as u32));
each!(multiply_add_bytes, u16, |a, b| {
    let ([a, c], [b, d]) = (a.to_le_bytes(), b.to_le_bytes());
    let product = |x: u8, y: u8| i16::from(x) .wrapping_mul(i16::from(y as i8));
    product(a, b).saturating_add(product(c, d)) as u16
});
each!(multiply_add, u32, |a, b| {
    let product = |shift: u32| i32::from((a >> shift) as i16).wrapping_mul(i32::from((b >> shift) as i16));
    product(0).wrapping_add(product(16)) as u32
});
each!(difference, u64, |a, b| a.to_le_bytes().iter().zip(b.to_le_bytes()).map(|(a, b)| u64::from(a.abs_diff(b))).sum());
each!(left_each_32, u32, |a, b| a.checked_shl(b).unwrap_or(0));
each!(left_each_64, u64, |a, b| if b < 64 { a << b } else { 0 });
each!(right_each_32, u32, |a, b| a.checked_shr(b).unwrap_or(0));
each!(right_each_64, u64, |a, b| if b < 64 { a >> b } else { 0 });
each!(right_each_i32, i32, |a, b| a >> (b as u32).min(31));

shift!(left_16, u16, |a, count| a << count, 0);
shift!(left_32, u32, |a, count| a << count, 0);
shift!(left_64, u64, |a, count| a << count, 0);
shift!(right_16, u16, |a, count| a >> count, 0);
shift!(right_32, u32, |a, count| a >> count, 0);
shift!(right_64, u64, |a, count| a >> count, 0);
shift!(right_i16, i16, |a, count| a >> count, a >> 15);
shift!(right_i32, i32, |a, count| a >> count, a >> 31);

pairs!(add_pairs_16, i16, i16, |a, b| a.wrapping_add(b));
pairs!(add_pairs_32, i32, i32, |a, b| a.wrapping_add(b));
pairs!(add_pairs_until, i16, i16, |a, b| a.saturating_add(b));
pairs!(sub_pairs_16, i16, i16, |a, b| a.wrapping_sub(b));
pairs!(sub_pairs_32, i32, i32, |a, b| a.wrapping_sub(b));
pairs!(sub_pairs_until, i16, i16, |a, b| a.saturating_sub(b));
