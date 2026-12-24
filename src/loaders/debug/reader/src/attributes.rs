use crate::dwarf::Reader;
use gimli::{AttributeValue, DebuggingInformationEntry, DwAt, Unit, UnitOffset};

pub type Entry<'a> = DebuggingInformationEntry<Reader<'a>>;

/// DWARF 4 can have types in .debug_types. Their places are after all those of .debug_info: gander gives
/// this module at most this many bytes.
const TYPES_SECTION: usize = 1 << 31;

/// The number of an entry, which no other entry of any unit has.
pub fn place(unit: &Unit<Reader>, offset: UnitOffset) -> Option<usize> {
    let in_info = offset.to_debug_info_offset(&unit.header).map(|offset| offset.0);
    in_info.or_else(|| offset.to_debug_types_offset(&unit.header).map(|offset| TYPES_SECTION + offset.0))
}

/// How an entry points to another one.
#[derive(Clone, Copy)]
pub enum Link { Place(usize), Signature(u64) }

pub fn link(unit: &Unit<Reader>, entry: &Entry, name: DwAt) -> Option<Link> {
    match entry.attr_value(name)? {
        AttributeValue::UnitRef(offset) => place(unit, offset).map(Link::Place),
        AttributeValue::DebugInfoRef(offset) => Some(Link::Place(offset.0)),
        AttributeValue::DebugTypesRef(signature) => Some(Link::Signature(signature.0)),
        _ => None,
    }
}

pub fn number(entry: &Entry, name: DwAt) -> Option<u64> { entry.attr_value(name)?.udata_value() }

/// A number that can be negative. Only one form says that it has a sign.
pub fn signed(entry: &Entry, name: DwAt) -> Option<i64> {
    match entry.attr_value(name)? {
        AttributeValue::Sdata(value) => Some(value),
        value => value.udata_value().map(|value| value as i64),
    }
}

pub fn flag(entry: &Entry, name: DwAt) -> bool { matches!(entry.attr_value(name), Some(AttributeValue::Flag(true))) }
