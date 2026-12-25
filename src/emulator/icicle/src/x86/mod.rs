//! What some instructions of x86 do. The descriptions of Ghidra only have a name for them, and Icicle does not know that name.
mod aes;
mod floats;
mod integers;
mod nan;
mod processor;
mod shuffles;
mod strings;
mod table;
mod x87;

use icicle_vm::{
    Vm,
    cpu::{Cpu, ExceptionCode, ValueSource, exec::helpers::PcodeOpHelper},
};
use pcode::{Value, VarNode};

/// Two inputs, the number in the instruction, and where the result goes. All have the size of a part.
type Part = fn(&[u8], &[u8], u8, &mut [u8]);

pub fn add_to(vm: &mut Vm) {
    vm.lifter.patchers.push(Box::new(nan::make_negative));
    let mut add = |name: &str, helper: PcodeOpHelper| {
        if let Some(id) = vm.cpu.arch.sleigh.get_userop(name) {
            vm.cpu.set_helper(id, helper);
        }
    };
    for (name, helper) in table::HELPERS.iter().chain(x87::HELPERS) {
        add(name, *helper);
    }
}

/// How the instruction gives its inputs.
#[derive(Clone, Copy)]
enum Inputs {
    /// Two, and maybe a number.
    Two,
    /// The second one, because the first one is only where the result goes.
    Second,
    /// Only one, and maybe a number.
    One,
}

/// The instructions with 32 bytes come as two of 16.
const SIZE: usize = 16;

struct Bytes {
    bytes: [u8; SIZE],
    size: usize,
}

impl std::ops::Deref for Bytes {
    type Target = [u8];
    fn deref(&self) -> &[u8] {
        &self.bytes[..self.size]
    }
}

#[inline]
fn apply(cpu: &mut Cpu, to: VarNode, args: [Value; 2], inputs: Inputs, part: Part) {
    let ([first, second], number) = match inputs {
        Inputs::Two => (args, cpu.args[0] as u8),
        Inputs::Second => ([args[1], args[1]], cpu.args[0] as u8),
        Inputs::One => ([args[0], args[0]], if args[1].is_const() { args[1].as_u64() as u8 } else { 0 }),
    };
    let mut result = [0; SIZE];
    part(&bytes_of(cpu, first), &bytes_of(cpu, second), number, &mut result[..to.size.into()]);
    write(cpu, to, result);
}

/// The first number of the result is of `part`, and the others are those of the first input.
#[inline]
fn apply_to_first(cpu: &mut Cpu, to: VarNode, args: [Value; 2], size: usize, part: Part) {
    let (a, b) = (bytes_of(cpu, args[0]), bytes_of(cpu, args[1]));
    let mut result = a.bytes;
    part(&a[..size], &b[..size], cpu.args[0] as u8, &mut result[..size]);
    write(cpu, to, result);
}

fn bytes_of(cpu: &Cpu, value: Value) -> Bytes {
    let size = usize::from(value.size());
    let number: u128 = match value {
        Value::Const(number, _) => number.into(),
        Value::Var(_) => match size {
            16 => cpu.read(value),
            8 => cpu.read::<u64>(value).into(),
            _ => (0..value.size()).map(|at| u128::from(cpu.read::<u8>(value.slice(at, 1))) << (8 * at)).sum(),
        },
    };
    Bytes { bytes: number.to_le_bytes(), size }
}

fn write(cpu: &mut Cpu, to: VarNode, bytes: [u8; SIZE]) {
    let number = u128::from_le_bytes(bytes);
    match to.size {
        16 => cpu.write_var(to, number),
        8 => cpu.write_var(to, number as u64),
        size => (0..size).for_each(|at| cpu.write_var(to.slice(at, 1), (number >> (8 * at)) as u8)),
    }
}

/// A quotient that does not fit stops the program, as a division by zero does.
fn stop_division(cpu: &mut Cpu, _: VarNode, _: [Value; 2]) {
    cpu.exception.code = ExceptionCode::DivisionException as u32;
}
