use crate::dwarf::Reader;
use gimli::{AttributeValue, DebuggingInformationEntry, DwAt, Dwarf, Unit, UnitOffset};

pub type Entry<'a> = DebuggingInformationEntry<Reader<'a>>;

/// DWARF 4 can have types in .debug_types. Their places are after all those of .debug_info: gander gives
/// this module at most this many bytes.
const TYPES_SECTION: usize = 1 << 31;

/// A unit, and what it needs to be read.
pub struct Source<'a, 'u> {
    pub dwarf: &'u Dwarf<Reader<'a>>,
    pub unit: &'u Unit<Reader<'a>>,
    /// How many bytes of .debug_info and of .debug_types the files before this one have.
    pub before: Before,
}

#[derive(Clone, Copy, Default)]
pub struct Before { pub info: usize, pub types: usize }

impl Source<'_, '_> {
    /// The number of an entry, which no other entry of any file has.
    pub fn place(&self, offset: UnitOffset) -> Option<usize> {
        let header = &self.unit.header;
        let in_info = offset.to_debug_info_offset(header).map(|offset| self.before.info + offset.0);
        in_info.or_else(|| offset.to_debug_types_offset(header).map(|offset| TYPES_SECTION + self.before.types + offset.0))
    }

    pub fn link(&self, entry: &Entry, name: DwAt) -> Option<Link> {
        match entry.attr_value(name)? {
            AttributeValue::UnitRef(offset) => self.place(offset).map(Link::Place),
            AttributeValue::DebugInfoRef(offset) => Some(Link::Place(self.before.info + offset.0)),
            AttributeValue::DebugTypesRef(signature) => Some(Link::Signature(signature.0)),
            _ => None,
        }
    }
}

/// How an entry points to another one.
#[derive(Clone, Copy)]
pub enum Link { Place(usize), Signature(u64) }

pub fn number(entry: &Entry, name: DwAt) -> Option<u64> { entry.attr_value(name)?.udata_value() }

/// A number that can be negative. Only one form says that it has a sign.
pub fn signed(entry: &Entry, name: DwAt) -> Option<i64> {
    match entry.attr_value(name)? {
        AttributeValue::Sdata(value) => Some(value),
        value => value.udata_value().map(|value| value as i64),
    }
}

pub fn flag(entry: &Entry, name: DwAt) -> bool { matches!(entry.attr_value(name), Some(AttributeValue::Flag(true))) }
