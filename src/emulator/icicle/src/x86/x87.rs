//! The numbers of 80 bits, which are `long double` in C. Icicle has only those of 64, and it reads the others wrong.
use std::cmp::Ordering;

use icicle_vm::cpu::{Cpu, ValueSource, exec::helpers::PcodeOpHelper};
use pcode::{Value, VarNode};
use rustc_apfloat::{
    Float, FloatConvert, Round, Status, StatusAnd,
    ieee::{Double, Single, X87DoubleExtended as Long},
};

pub const HELPERS: &[(&str, PcodeOpHelper)] = &[
    ("gander_x87_add", |cpu, to, args| calculate(cpu, to, args, |a, b, round| a.add_r(b, round))),
    ("gander_x87_subtract", |cpu, to, args| calculate(cpu, to, args, |a, b, round| a.add_r(if b.is_nan() { b } else { -b }, round))),
    ("gander_x87_multiply", |cpu, to, args| calculate(cpu, to, args, |a, b, round| a.mul_r(b, round))),
    ("gander_x87_divide", |cpu, to, args| calculate(cpu, to, args, |a, b, round| a.div_r(b, round))),
    ("gander_x87_remainder", |cpu, to, args| calculate(cpu, to, args, |a, b, _| a.c_fmod(b))),
    ("gander_x87_nearest_remainder", |cpu, to, args| calculate(cpu, to, args, |a, b, _| a.ieee_rem(b))),
    ("gander_x87_remainder_quotient", |cpu, to, args| quotient(cpu, to, args, false)),
    ("gander_x87_nearest_remainder_quotient", |cpu, to, args| quotient(cpu, to, args, true)),
    ("fscale", |cpu, to, args| calculate(cpu, to, args, scale)),
    ("gander_x87_root", |cpu, to, args| change(cpu, to, args, root)),
    ("gander_x87_round", |cpu, to, args| change(cpu, to, args, |a, round| a.round_to_integral(round).value)),
    ("gander_x87_abs", |cpu, to, args| write(cpu, to, read(cpu, args[0]).abs())),
    ("gander_x87_negate", |cpu, to, args| write(cpu, to, -read(cpu, args[0]))),
    ("extract_significand", |cpu, to, args| change(cpu, to, args, |a, _| if a.is_finite_non_zero() { a.scalbn(-a.ilogb()) } else { a })),
    ("extract_exponent", |cpu, to, args| change(cpu, to, args, |a, _| exponent(a))),
    ("gander_x87_compare", compare),
    ("gander_x87_kind", kind),
    ("gander_x87_constant", |cpu, to, args| write(cpu, to, Long::from_bits(CONSTANTS[args[0].as_u64() as usize]))),
    ("gander_x87_from_int", from_int),
    ("gander_x87_to_int", to_int),
    ("gander_x87_from_float", from_float),
    ("gander_x87_to_float", to_float),
    // These have only the exactness of a number of 64 bits.
    ("fsin", |cpu, to, args| nearly(cpu, to, args, |a, _| a.sin())),
    ("fcos", |cpu, to, args| nearly(cpu, to, args, |a, _| a.cos())),
    ("fptan", |cpu, to, args| nearly(cpu, to, args, |a, _| a.tan())),
    ("fpatan", |cpu, to, args| nearly(cpu, to, args, f64::atan2)),
    ("f2xm1", |cpu, to, args| nearly(cpu, to, args, |a, _| (a * std::f64::consts::LN_2).exp_m1())),
    ("log2", |cpu, to, args| nearly(cpu, to, args, |a, _| a.log2())),
];

/// The logarithm in base 2 of 10 and of e, pi, the one in base 10 of 2, and the natural one of 2.
const CONSTANTS: [u128; 5] = [0x4000_d49a784bcd1b8afe, 0x3fff_b8aa3b295c17f0bc, 0x4000_c90fdaa22168c235, 0x3ffd_9a209a84fbcff799, 0x3ffe_b17217f7d1cf79ac];
/// What the processor gives when there is no result: a negative NaN.
const NO_RESULT: u128 = 0xffff_c000000000000000;

fn read(cpu: &Cpu, value: Value) -> Long {
    if value.is_const() {
        return Long::from_bits(value.as_u64().into());
    }
    let low: u64 = cpu.read(value.slice(0, 8));
    let high: u16 = cpu.read(value.slice(8, 2));
    Long::from_bits(u128::from(high) << 64 | u128::from(low))
}

fn write(cpu: &mut Cpu, to: VarNode, number: Long) {
    let bits = number.to_bits();
    cpu.write_var(to.slice(0, 8), bits as u64);
    cpu.write_var(to.slice(8, 2), (bits >> 64) as u16);
}

/// What to do with the bits that do not fit. The program says it in the control word.
fn rounding(control: u16) -> Round {
    match control >> 10 & 3 {
        0 => Round::NearestTiesToEven,
        1 => Round::TowardNegative,
        2 => Round::TowardPositive,
        _ => Round::TowardZero,
    }
}

fn calculate(cpu: &mut Cpu, to: VarNode, args: [Value; 2], step: fn(Long, Long, Round) -> StatusAnd<Long>) {
    let [a, b] = args.map(|arg| read(cpu, arg));
    let result = step(a, b, rounding(cpu.args[0] as u16)).value;
    let is_new = result.is_nan() && !a.is_nan() && !b.is_nan();
    write(cpu, to, if is_new { Long::from_bits(NO_RESULT) } else { result });
}

fn change(cpu: &mut Cpu, to: VarNode, args: [Value; 2], step: fn(Long, Round) -> Long) {
    let a = read(cpu, args[0]);
    let control: u16 = if args[1].size() == 2 { cpu.read(args[1]) } else { 0 };
    let result = step(a, rounding(control));
    write(cpu, to, if result.is_nan() && !a.is_nan() { Long::from_bits(NO_RESULT) } else { result });
}

fn scale(a: Long, b: Long, round: Round) -> StatusAnd<Long> {
    let result = if b.is_nan() {
        b
    } else if b.is_infinite() {
        if b.is_negative() { a.mul_r(Long::ZERO, round).value } else { a.mul_r(Long::INFINITY, round).value }
    } else {
        a.scalbn_r(b.to_i128_r(32, Round::TowardZero, &mut false).value as i32, round)
    };
    Status::OK.and(result)
}

fn exponent(a: Long) -> Long {
    if a.is_zero() {
        -Long::INFINITY
    } else if a.is_infinite() {
        Long::INFINITY
    } else if a.is_nan() {
        a
    } else {
        Long::from_i128(a.ilogb().into()).value
    }
}

/// `rustc_apfloat` has no square root. This one takes the root of an integer of 128 bits, which has the 64 of the result.
fn root(a: Long, round: Round) -> Long {
    if a.is_zero() || a.is_nan() || (a.is_infinite() && !a.is_negative()) {
        return a;
    }
    if a.is_negative() {
        return Long::from_bits(NO_RESULT);
    }
    let exponent = a.ilogb();
    let digits = a.scalbn(63 - exponent).to_u128(64).value;
    let is_odd = exponent & 1;
    let whole = digits << (63 + is_odd);
    let root = whole.isqrt();
    let rest = whole - root * root;
    let up = match round {
        Round::NearestTiesToEven => rest > root,
        Round::TowardPositive => rest > 0,
        _ => false,
    };
    Long::from_u128(root + u128::from(up)).value.scalbn((exponent - is_odd) / 2 - 63)
}

/// The three low bits of the quotient whose remainder the processor gives.
fn quotient(cpu: &mut Cpu, to: VarNode, args: [Value; 2], is_nearest: bool) {
    let [a, b] = args.map(|arg| read(cpu, arg).abs());
    let bits = if a.is_finite() && b.is_finite_non_zero() {
        let rest = a.c_fmod(b.scalbn(3)).value;
        let round = if is_nearest { Round::NearestTiesToEven } else { Round::TowardZero };
        let exact = rest.c_fmod(b).value;
        let whole = ((rest - exact).value / b).value.to_u128(8).value;
        let goes_up = round == Round::NearestTiesToEven && a.ieee_rem(b).value.is_negative() && !exact.is_zero();
        (whole + u128::from(goes_up)) as u8 & 7
    } else {
        0
    };
    cpu.write_var(to, bits);
}

/// 1 for less, 2 for equal, 4 for greater, and 8 when one of them is not a number.
fn compare(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let relation: u8 = match read(cpu, args[0]).partial_cmp(&read(cpu, args[1])) {
        Some(Ordering::Less) => 1,
        Some(Ordering::Equal) => 2,
        Some(Ordering::Greater) => 4,
        None => 8,
    };
    cpu.write_var(to, relation);
}

/// The status word that says which kind of number it is.
fn kind(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let a = read(cpu, args[0]);
    let kind: u16 = if a.is_nan() {
        0x100
    } else if a.is_infinite() {
        0x500
    } else if a.is_zero() {
        0x4000
    } else if a.is_denormal() {
        0x4400
    } else {
        0x400
    };
    cpu.write_var(to, kind | u16::from(a.is_negative()) << 9);
}

fn from_int(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let number: i64 = match args[0].size() {
        _ if args[0].is_const() => args[0].as_u64() as i64,
        2 => cpu.read::<i16>(args[0]).into(),
        4 => cpu.read::<i32>(args[0]).into(),
        _ => cpu.read::<u64>(args[0]) as i64,
    };
    write(cpu, to, Long::from_i128(number.into()).value);
}

/// A number that does not fit gives the smallest one.
fn to_int(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let bits = 8 * usize::from(to.size);
    let result = read(cpu, args[0]).to_i128_r(bits, Round::TowardZero, &mut false);
    let number = if result.status.contains(Status::INVALID_OP) { i64::MIN >> (64 - bits) } else { result.value as i64 };
    match to.size {
        2 => cpu.write_var(to, number as u16),
        4 => cpu.write_var(to, number as u32),
        _ => cpu.write_var(to, number as u64),
    }
}

fn from_float(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let number: Long = if args[0].size() == 4 {
        Single::from_bits(cpu.read::<u32>(args[0]).into()).convert(&mut false).value
    } else {
        Double::from_bits(cpu.read::<u64>(args[0]).into()).convert(&mut false).value
    };
    write(cpu, to, number);
}

fn to_float(cpu: &mut Cpu, to: VarNode, args: [Value; 2]) {
    let (number, round) = (read(cpu, args[0]), rounding(cpu.read(args[1])));
    if to.size == 4 {
        let result: Single = number.convert_r(round, &mut false).value;
        cpu.write_var(to, result.to_bits() as u32);
    } else {
        let result: Double = number.convert_r(round, &mut false).value;
        cpu.write_var(to, result.to_bits() as u64);
    }
}

fn nearly(cpu: &mut Cpu, to: VarNode, args: [Value; 2], step: fn(f64, f64) -> f64) {
    let read_nearly = |arg: Value| {
        let number: Double = read(cpu, arg).convert(&mut false).value;
        f64::from_bits(number.to_bits() as u64)
    };
    let a = read_nearly(args[0]);
    let b = if args[1].size() == 10 { read_nearly(args[1]) } else { 0.0 };
    let result = step(a, b);
    let result: Long = Double::from_bits(result.to_bits().into()).convert(&mut false).value;
    write(cpu, to, if result.is_nan() && !a.is_nan() && !b.is_nan() { Long::from_bits(NO_RESULT) } else { result });
}
