use crate::attributes::{Entry, Source};
use crate::dwarf::{Reader, is_code};
use crate::entities::Entities;
use crate::output::{Location, NONE, Output, Variable};
use crate::types::Types;
use gimli::{AttributeValue, DW_AT_location, Encoding, Expression, Operation};

/// What `DW_AT_frame_base` says: the places of variables count from here.
#[derive(Clone, Copy)]
pub enum FrameBase { Register(u16), CallFrame, Unknown }

/// The numbers are the kinds in ../../readVariables.ts.
#[derive(Clone, Copy)]
enum Place { Other = 0, Address, Register, Memory, CallFrame, Constant, EntryValue }

struct Found { at: usize, function: Option<usize>, parameter: bool, locations: Vec<Location> }

#[derive(Default)]
pub struct Variables { all: Vec<Found> }

impl Variables {
    /// `function` is its number and where its places count from. Without it, only a fixed address matters.
    pub fn add<'a>(&mut self, source: &Source<'a, '_>, at: usize, entry: &Entry<'a>, function: Option<(usize, FrameBase)>, code: &[u64]) -> gimli::Result<()> {
        let base = function.map_or(FrameBase::Unknown, |(_, base)| base);
        let mut locations = Vec::new();
        match entry.attr_value(DW_AT_location) {
            Some(AttributeValue::Exprloc(expression)) => locations.push(describe(source, expression, base, 0, u64::MAX)),
            Some(value) => if let Some(mut list) = source.dwarf.attr_locations(source.unit, value)? {
                while let Some(entry) = list.next()? {
                    if entry.range.begin < entry.range.end && is_code(code, entry.range.begin) {
                        locations.push(describe(source, entry.data, base, entry.range.begin, entry.range.end));
                    }
                }
            },
            None => {}
        }
        // A static variable of a function has an address, like a global one.
        let fixed = matches!(locations[..], [Location { kind, .. }] if kind == Place::Address as u32);
        if function.is_some() || fixed {
            let parameter = entry.tag() == gimli::DW_TAG_formal_parameter;
            self.all.push(Found { at, function: function.map(|(function, _)| function), parameter, locations });
        }
        Ok(())
    }

    /// The variables of a function are together, and in the order of the source.
    pub fn finish(mut self, entities: &Entities, types: &Types, output: &mut Output) {
        self.all.sort_by_key(|variable| variable.function);
        for Found { at, function, parameter, locations } in self.all {
            let name = if function.is_some() { entities.own_name(at, output) } else { entities.full_name(at, output) };
            output.variables.push(Variable {
                function: function.map_or(NONE, |function| function as u32), name, of: types.index_of(entities.type_of(at)), parameter: parameter.into(),
                first_location: output.locations.len() as u32, locations: locations.len() as u32,
            });
            output.locations.extend(locations);
        }
    }
}

pub fn frame_base(encoding: Encoding, entry: &Entry) -> FrameBase {
    let Some(AttributeValue::Exprloc(expression)) = entry.attr_value(gimli::DW_AT_frame_base) else { return FrameBase::Unknown };
    match operations(encoding, expression) {
        (Some(Operation::Register { register }), None) => FrameBase::Register(register.0),
        (Some(Operation::CallFrameCFA), None) => FrameBase::CallFrame,
        _ => FrameBase::Unknown,
    }
}

/// Most places are one operation. Others, such as a value in two registers, are not described.
fn describe<'a>(source: &Source<'a, '_>, expression: Expression<Reader<'a>>, base: FrameBase, start: u64, end: u64) -> Location {
    let encoding = source.unit.encoding();
    let (kind, register, value) = match operations(encoding, expression) {
        (Some(operation), None) => match operation {
            Operation::Address { address } => (Place::Address, 0, address as i64),
            Operation::AddressIndex { index } => source.dwarf.address(source.unit, index).map_or((Place::Other, 0, 0), |address| (Place::Address, 0, address as i64)),
            Operation::Register { register } => (Place::Register, register.0, 0),
            Operation::RegisterOffset { register, offset, .. } => (Place::Memory, register.0, offset),
            Operation::FrameOffset { offset } => match base {
                FrameBase::Register(register) => (Place::Memory, register, offset),
                FrameBase::CallFrame => (Place::CallFrame, 0, offset),
                FrameBase::Unknown => (Place::Other, 0, 0),
            },
            _ => (Place::Other, 0, 0),
        },
        // The variable has no place, but its value is known.
        (Some(operation), Some(Operation::StackValue)) => match operation {
            Operation::UnsignedConstant { value } => (Place::Constant, 0, value as i64),
            Operation::SignedConstant { value } => (Place::Constant, 0, value),
            Operation::EntryValue { expression } => match operations(encoding, Expression(expression)) {
                (Some(Operation::Register { register }), None) => (Place::EntryValue, register.0, 0),
                _ => (Place::Other, 0, 0),
            },
            _ => (Place::Other, 0, 0),
        },
        _ => (Place::Other, 0, 0),
    };
    Location { start, end, kind: kind as u32, register: register.into(), value }
}

/// The operations of an expression with one or two of them.
fn operations<'a>(encoding: Encoding, expression: Expression<Reader<'a>>) -> (Option<Operation<Reader<'a>>>, Option<Operation<Reader<'a>>>) {
    let mut all = expression.operations(encoding);
    match (all.next(), all.next(), all.next()) {
        (Ok(first), Ok(second), Ok(None)) => (first, second),
        _ => (None, None),
    }
}
