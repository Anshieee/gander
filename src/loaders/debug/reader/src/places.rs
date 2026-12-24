use crate::attributes::Source;
use crate::dwarf::Reader;
use crate::output::{Output, Piece, Place};
use gimli::{Expression, Operation, Register};

/// What `DW_AT_frame_base` says: the places of variables count from here.
#[derive(Clone, Copy)]
pub enum FrameBase {
    Register(u16),
    /// This far from the value of rsp before the call. Clang gives a number other than 0 for code without rbp.
    CallFrame(i64),
    Unknown,
}

/// The numbers are the kinds in ../../readVariables.ts.
#[derive(Clone, Copy)]
enum Kind { Other = 0, Address, Register, Memory, CallFrame, Constant, EntryValue, ComputedAddress, ComputedValue, Pieces, Bytes, Nowhere, RemovedParameter }

const OTHER: Place = Place { kind: Kind::Other as u32, register: 0, value: 0 };

/// One operation, and its bytes.
type Step<'a> = (Operation<Reader<'a>>, &'a [u8]);

/// Where a variable is. None: the compiler removed it.
pub fn describe<'a>(source: &Source<'a, '_>, expression: Expression<Reader<'a>>, base: FrameBase, output: &mut Output) -> Option<Place> {
    let Some(steps) = steps(source, expression) else { return Some(OTHER) };
    if steps.is_empty() { return None }
    if !steps.iter().any(|(step, _)| matches!(step, Operation::Piece { .. })) { return Some(simple(source, &steps, base, output)) }

    let mut pieces = Vec::new();
    let mut rest = &steps[..];
    while !rest.is_empty() {
        let Some(end) = rest.iter().position(|(step, _)| matches!(step, Operation::Piece { .. })) else { return Some(OTHER) };
        let (Operation::Piece { size_in_bits, bit_offset: None }, _) = &rest[end] else { return Some(OTHER) };
        if size_in_bits % 8 != 0 { return Some(OTHER) }
        let place = if end == 0 { Place { kind: Kind::Nowhere as u32, ..OTHER } } else { simple(source, &rest[..end], base, output) };
        pieces.push(Piece { size: (size_in_bits / 8) as u32, place });
        rest = &rest[end + 1..];
    }
    let place = Place { kind: Kind::Pieces as u32, register: pieces.len() as u32, value: output.pieces.len() as i64 };
    output.pieces.extend(pieces);
    Some(place)
}

/// The value of an expression that gives one, and not a place. Clang writes the register that has it.
pub fn value_of<'a>(source: &Source<'a, '_>, expression: Expression<Reader<'a>>, base: FrameBase, output: &mut Output) -> Option<Place> {
    let mut steps = steps(source, expression)?;
    if steps.is_empty() { return None }
    if !matches!(steps[..], [(Operation::Register { .. }, _)]) && !matches!(steps.last(), Some((Operation::StackValue, _))) { steps.push((Operation::StackValue, &[])) }
    Some(simple(source, &steps, base, output))
}

/// The register of an expression that has nothing else.
pub fn only_register<'a>(source: &Source<'a, '_>, expression: Expression<Reader<'a>>) -> Option<u16> {
    match steps(source, expression).as_deref() {
        Some([(Operation::Register { register }, _)]) => Some(register.0),
        _ => None,
    }
}

/// The register that `DW_AT_frame_base` names, or the call frame.
pub fn frame_base<'a>(source: &Source<'a, '_>, expression: Expression<Reader<'a>>) -> FrameBase {
    match steps(source, expression).as_deref() {
        Some([(Operation::Register { register }, _)]) => FrameBase::Register(register.0),
        Some([(Operation::CallFrameCFA, _)]) => FrameBase::CallFrame(0),
        Some([(Operation::CallFrameCFA, _), (Operation::SignedConstant { value }, _), (Operation::Plus, _)]) => FrameBase::CallFrame(*value),
        _ => FrameBase::Unknown,
    }
}

/// None: the expression is damaged, or has an operation that gimli does not know.
fn steps<'a>(source: &Source<'a, '_>, expression: Expression<Reader<'a>>) -> Option<Vec<Step<'a>>> {
    let bytes = expression.0.slice();
    let mut all = expression.clone().operations(source.unit.encoding());
    let mut found = Vec::new();
    let mut start = 0;
    while let Some(step) = all.next().ok()? {
        let end = all.offset_from(&expression);
        found.push((step, &bytes[start..end]));
        start = end;
    }
    Some(found)
}

fn simple<'a>(source: &Source<'a, '_>, steps: &[Step<'a>], base: FrameBase, output: &mut Output) -> Place {
    let place = |kind: Kind, register: u16, value: i64| Place { kind: kind as u32, register: register.into(), value };
    match steps {
        [(Operation::Address { address }, _)] => place(Kind::Address, 0, *address as i64),
        [(Operation::AddressIndex { index }, _)] => source.dwarf.address(source.unit, *index).map_or(OTHER, |address| place(Kind::Address, 0, address as i64)),
        [(Operation::Register { register }, _)] => place(Kind::Register, register.0, 0),
        [(Operation::RegisterOffset { register, offset, base_type }, _)] if base_type.0 == 0 => place(Kind::Memory, register.0, *offset),
        [(Operation::FrameOffset { offset }, _)] => match base {
            FrameBase::Register(register) => place(Kind::Memory, register, *offset),
            FrameBase::CallFrame(start) => place(Kind::CallFrame, 0, start.wrapping_add(*offset)),
            FrameBase::Unknown => OTHER,
        },
        [(Operation::ImplicitValue { data }, _)] => { let (start, size) = output.keep(data.slice()); Place { kind: Kind::Bytes as u32, register: size, value: start } }
        // The variable has no place, but its value is known.
        [(Operation::UnsignedConstant { value }, _), (Operation::StackValue, _)] => place(Kind::Constant, 0, *value as i64),
        [(Operation::SignedConstant { value }, _), (Operation::StackValue, _)] => place(Kind::Constant, 0, *value),
        [(Operation::EntryValue { expression }, _), (Operation::StackValue, _)] => only_register(source, Expression(*expression)).map_or(OTHER, |register| place(Kind::EntryValue, register, 0)),
        [(Operation::ParameterRef { offset }, _), (Operation::StackValue, _)] => source.place(*offset).map_or(OTHER, |at| place(Kind::RemovedParameter, 0, at as i64)),
        // All of the register, with the type that the value has in it.
        [(Operation::RegisterOffset { register, offset: 0, base_type }, _), (Operation::StackValue, _)] if base_type.0 != 0 => place(Kind::Register, register.0, 0),
        [steps @ .., (Operation::StackValue, _)] => compute(source, steps, base, Kind::ComputedValue, output),
        _ => compute(source, steps, base, Kind::ComputedAddress, output),
    }
}

/// Keeps an expression for `evaluate` in the engine, without what only the unit of the variable can explain.
fn compute<'a>(source: &Source<'a, '_>, steps: &[Step<'a>], base: FrameBase, kind: Kind, output: &mut Output) -> Place {
    let mut all = Vec::new();
    for (step, bytes) in steps {
        match step {
            Operation::FrameOffset { offset } => match base {
                FrameBase::Register(register) if register < 32 => { all.push(gimli::DW_OP_breg0.0 + register as u8); all.extend(sleb(*offset)) }
                FrameBase::CallFrame(start) => { all.extend([gimli::DW_OP_call_frame_cfa.0, gimli::DW_OP_consts.0]); all.extend(sleb(start.wrapping_add(*offset))); all.push(gimli::DW_OP_plus.0) }
                _ => return OTHER,
            },
            Operation::AddressIndex { index } => match source.dwarf.address(source.unit, *index) {
                Ok(address) => { all.push(gimli::DW_OP_addr.0); all.extend(address.to_le_bytes()) }
                Err(_) => return OTHER,
            },
            Operation::RegisterOffset { register: Register(0..32), base_type, .. } | Operation::Deref { base_type, space: false, .. } if base_type.0 == 0 => all.extend(*bytes),
            Operation::Address { .. } | Operation::UnsignedConstant { .. } | Operation::SignedConstant { .. } | Operation::PlusConstant { .. } | Operation::CallFrameCFA
            | Operation::Drop | Operation::Pick { .. } | Operation::Swap | Operation::Abs | Operation::And | Operation::Div | Operation::Minus | Operation::Mod
            | Operation::Mul | Operation::Neg | Operation::Not | Operation::Or | Operation::Plus | Operation::Shl | Operation::Shr | Operation::Shra | Operation::Xor
            | Operation::Eq | Operation::Ge | Operation::Gt | Operation::Le | Operation::Lt | Operation::Ne => all.extend(*bytes),
            Operation::EntryValue { expression } if only_register(source, Expression(*expression)).is_some() => all.extend(*bytes),
            _ => return OTHER,
        }
    }
    let (start, size) = output.keep(&all);
    Place { kind: kind as u32, register: size, value: start }
}

fn sleb(mut value: i64) -> Vec<u8> {
    let mut bytes = Vec::new();
    loop {
        let byte = (value & 0x7f) as u8;
        value >>= 7;
        if (value == 0 && byte & 0x40 == 0) || (value == -1 && byte & 0x40 != 0) { bytes.push(byte); return bytes }
        bytes.push(byte | 0x80);
    }
}
