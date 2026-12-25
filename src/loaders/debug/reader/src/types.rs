use crate::attributes::{Entry, flag, number, signed};
use crate::entities::Entities;
use crate::output::{Child, NONE, NO_SIZE, Output, Type};
use crate::shared::Shared;
use gimli::{AttributeValue, DwTag};

/// The numbers are the kinds in ../../readTypes.ts.
fn kind_of(tag: DwTag) -> Option<u32> {
    Some(match tag {
        gimli::DW_TAG_base_type => 1,
        gimli::DW_TAG_pointer_type => 2,
        gimli::DW_TAG_reference_type => 3,
        gimli::DW_TAG_rvalue_reference_type => 4,
        gimli::DW_TAG_const_type => 5,
        gimli::DW_TAG_volatile_type => 6,
        gimli::DW_TAG_restrict_type => 7,
        gimli::DW_TAG_atomic_type => 8,
        gimli::DW_TAG_typedef | gimli::DW_TAG_template_alias => 9,
        gimli::DW_TAG_structure_type => 10,
        gimli::DW_TAG_class_type | gimli::DW_TAG_interface_type => 11,
        gimli::DW_TAG_union_type => 12,
        gimli::DW_TAG_enumeration_type => 13,
        gimli::DW_TAG_array_type => 14,
        gimli::DW_TAG_subroutine_type => 15,
        gimli::DW_TAG_unspecified_type | gimli::DW_TAG_ptr_to_member_type | gimli::DW_TAG_string_type | gimli::DW_TAG_set_type
            | gimli::DW_TAG_subrange_type | gimli::DW_TAG_file_type | gimli::DW_TAG_shared_type | gimli::DW_TAG_packed_type
            | gimli::DW_TAG_immutable_type | gimli::DW_TAG_dynamic_type | gimli::DW_TAG_coarray_type => OTHER,
        _ => return None,
    })
}
const OTHER: u32 = 0;
const FUNCTION: u32 = 15;

pub fn is_type(tag: DwTag) -> bool { kind_of(tag).is_some() }

/// The numbers are the kinds in ../../readTypes.ts.
#[derive(Clone, Copy)]
enum ChildKind { Member = 1, Base, VirtualBase, Value, Parameter, Dimension }

struct Open { at: usize, tag: DwTag, size: u64, extra: u32, children: Vec<Part> }
/// A child, with the place of its entry in .debug_info. Its name and its type are looked up at the end.
struct Part { at: usize, kind: ChildKind, value: i64, bit_offset: u32, bit_size: u32 }

/// The types of the units that were read, in the order of the file.
#[derive(Default)]
pub struct Types {
    all: Vec<Open>,
    /// The place of each one and its position in `all`, in order of place.
    by_place: Vec<(u32, u32)>,
    /// The number of each one in the result, by its position. Equal types have the same.
    numbers: Vec<u32>,
}

impl Types {
    pub fn add(&mut self, at: usize, entry: &Entry) -> usize {
        let extra = match entry.tag() {
            gimli::DW_TAG_base_type => match entry.attr_value(gimli::DW_AT_encoding) { Some(AttributeValue::Encoding(encoding)) => encoding.0.into(), _ => 0 },
            tag if kind_of(tag) == Some(OTHER) => tag.0.into(),
            _ => 0,
        };
        let size = if flag(entry, gimli::DW_AT_declaration) { None } else { number(entry, gimli::DW_AT_byte_size) };
        self.all.push(Open { at, tag: entry.tag(), size: size.unwrap_or(NO_SIZE), extra, children: Vec::new() });
        self.all.len() - 1
    }

    /// Adds an entry that is directly inside a type. Methods and nested types are not part of its data.
    pub fn add_child(&mut self, owner: usize, at: usize, entry: &Entry) {
        let owner = &mut self.all[owner];
        let mut add = |kind, value| owner.children.push(Part { at, kind, value, bit_offset: 0, bit_size: 0 });
        match entry.tag() {
            // A static member is a variable, and it is not in the memory of the record.
            gimli::DW_TAG_member if !flag(entry, gimli::DW_AT_declaration) && !flag(entry, gimli::DW_AT_external) => {
                let (value, bit_offset, bit_size) = place_of_member(entry);
                owner.children.push(Part { at, kind: ChildKind::Member, value, bit_offset, bit_size });
            }
            gimli::DW_TAG_inheritance => match number(entry, gimli::DW_AT_data_member_location) {
                Some(offset) => add(ChildKind::Base, offset as i64),
                None => add(ChildKind::VirtualBase, 0), // the program looks up its place
            },
            gimli::DW_TAG_enumerator => add(ChildKind::Value, signed(entry, gimli::DW_AT_const_value).unwrap_or(0)),
            gimli::DW_TAG_formal_parameter => add(ChildKind::Parameter, 0),
            gimli::DW_TAG_unspecified_parameters if kind_of(owner.tag) == Some(FUNCTION) => owner.extra = 1,
            gimli::DW_TAG_subrange_type if owner.tag == gimli::DW_TAG_array_type => {
                let count = number(entry, gimli::DW_AT_count).map(|count| count as i64);
                add(ChildKind::Dimension, count.or_else(|| signed(entry, gimli::DW_AT_upper_bound).map(|last| last.wrapping_add(1))).unwrap_or(-1));
            }
            _ => {}
        }
    }

    /// Leaves out the entries that only point to a type in a unit of its own.
    pub fn keep_whole(&mut self, entities: &Entities) {
        self.all.retain(|open| entities.whole(open.at).is_none());
        self.by_place = self.all.iter().enumerate().map(|(index, open)| (open.at as u32, index as u32)).collect();
        self.by_place.sort_unstable();
    }

    /// The number of a type in the result.
    pub fn index_of(&self, place: Option<usize>) -> u32 { self.position(place).map_or(NONE, |position| self.numbers[position as usize]) }

    fn position(&self, place: Option<usize>) -> Option<u32> {
        let at = place? as u32;
        self.by_place.binary_search_by_key(&at, |&(at, _)| at).ok().map(|found| self.by_place[found].1)
    }

    pub fn finish(&mut self, entities: &Entities, shared: &mut Shared, output: &mut Output) {
        let (mut types, mut all_children) = (Vec::with_capacity(self.all.len()), Vec::new());
        for Open { at, tag, size, extra, children } in std::mem::take(&mut self.all) {
            let first_child = all_children.len() as u32;
            for Part { at, kind, value, bit_offset, bit_size } in &children {
                let name = entities.own_name(*at, output);
                let of = self.position(entities.type_of(*at)).unwrap_or(NONE);
                all_children.push(Child { name, of, value: *value, bit_offset: *bit_offset, bit_size: *bit_size, kind: *kind as u32 });
            }
            let name = entities.full_name(at, output);
            let (file, line) = entities.declared_at(at);
            let of = self.position(entities.type_of(at)).unwrap_or(NONE);
            types.push(Type { kind: kind_of(tag).unwrap_or(OTHER), name, size, of, first_child, children: children.len() as u32, extra, file, line });
        }
        self.numbers = shared.add(&types, &all_children, output);
    }
}

/// The offset in bytes, and for a bit field its first bit after it and its number of bits.
fn place_of_member(entry: &Entry) -> (i64, u32, u32) {
    let offset = number(entry, gimli::DW_AT_data_member_location).unwrap_or(0);
    let Some(bits) = number(entry, gimli::DW_AT_bit_size) else { return (offset as i64, 0, 0) };
    // Until version 3, the bit offset counts from the highest bit of a storage unit.
    let old = || Some((number(entry, gimli::DW_AT_byte_size)? * 8).wrapping_sub(number(entry, gimli::DW_AT_bit_offset)?).wrapping_sub(bits));
    let first = number(entry, gimli::DW_AT_data_bit_offset).or_else(old).unwrap_or(0);
    (offset.wrapping_add(first / 8) as i64, (first % 8) as u32, bits as u32)
}
