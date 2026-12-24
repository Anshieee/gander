use crate::dwarf::Reader;
use gimli::{AttributeValue, DebuggingInformationEntry, DwAt, Unit};

pub type Entry<'a> = DebuggingInformationEntry<Reader<'a>>;

/// How an entry points to another one.
#[derive(Clone, Copy)]
pub enum Link { Place(usize), Signature(u64) }

pub fn link(unit: &Unit<Reader>, entry: &Entry, name: DwAt) -> Option<Link> {
    match entry.attr_value(name)? {
        AttributeValue::UnitRef(offset) => offset.to_debug_info_offset(&unit.header).map(|offset| Link::Place(offset.0)),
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
