use crate::attributes::{Entry, Source, signed};
use crate::dwarf::is_code;
use crate::entities::Entities;
use crate::functions::Functions;
use crate::output::{Location, NONE, Output, Place, Variable};
use crate::places::{FrameBase, describe};
use crate::types::Types;
use gimli::{AttributeValue, DW_AT_const_value, DW_AT_location};
use std::collections::{HashMap, HashSet};

/// The kinds of `Place` that this file needs, in places.rs.
const ADDRESS: u32 = 1;
const CONSTANT: u32 = 5;

/// The function that a variable belongs to: its number, where its places count from, and the block with braces, if any.
#[derive(Clone, Copy)]
pub struct Owner { pub function: usize, pub base: FrameBase, pub block: Option<usize> }

struct Found { at: usize, owner: Option<Owner>, abstracted: Option<usize>, parameter: bool, locations: Vec<Location> }

#[derive(Default)]
pub struct Variables { all: Vec<Found>, blocks: Vec<Vec<(u64, u64)>> }

impl Variables {
    /// The number of a block. None: the file does not say where its code is.
    pub fn add_block<'a>(&mut self, source: &Source<'a, '_>, entry: &Entry<'a>, code: &[u64]) -> gimli::Result<Option<usize>> {
        let ranges = source.code_of(entry, code)?;
        if ranges.is_empty() { return Ok(None) }
        self.blocks.push(ranges);
        Ok(Some(self.blocks.len() - 1))
    }

    /// Without an `owner`, only a fixed address matters. `abstracted`: the function without code that has it.
    #[allow(clippy::too_many_arguments)]
    pub fn add<'a>(&mut self, source: &Source<'a, '_>, at: usize, entry: &Entry<'a>, owner: Option<Owner>, abstracted: Option<usize>, code: &[u64], output: &mut Output) -> gimli::Result<()> {
        let base = owner.map_or(FrameBase::Unknown, |owner| owner.base);
        let mut locations = Vec::new();
        let mut add = |place: Option<Place>, start, end| locations.extend(place.map(|place| Location { start, end, place }));
        match entry.attr_value(DW_AT_location) {
            Some(AttributeValue::Exprloc(expression)) => add(describe(source, expression, base, output), 0, u64::MAX),
            Some(value) => if let Some(mut list) = source.dwarf.attr_locations(source.unit, value)? {
                while let Some(entry) = list.next()? {
                    if entry.range.begin < entry.range.end && is_code(code, entry.range.begin) {
                        add(describe(source, entry.data, base, output), entry.range.begin, entry.range.end);
                    }
                }
            },
            None => add(signed(entry, DW_AT_const_value).map(|value| Place { kind: CONSTANT, register: 0, value }), 0, u64::MAX),
        }
        // A static variable of a function has an address, like a global one.
        let fixed = matches!(locations[..], [Location { place: Place { kind: ADDRESS, .. }, .. }]);
        if owner.is_some() || fixed {
            let parameter = entry.tag() == gimli::DW_TAG_formal_parameter;
            self.all.push(Found { at, owner, abstracted, parameter, locations });
        }
        Ok(())
    }

    /// The static variables of a function are described only once, although the compiler made several copies of it.
    pub fn share(&mut self, functions: &Functions, entities: &Entities) {
        let mut statics: HashMap<usize, Vec<usize>> = HashMap::new();
        for (i, found) in self.all.iter().enumerate() { if let Some(function) = found.abstracted { statics.entry(function).or_default().push(i) } }
        if statics.is_empty() { return }
        let repeated: HashSet<_> = self.all.iter().filter_map(|found| Some((found.owner?.function, entities.origin_of(found.at)?))).collect();
        for (origin, function) in functions.origins(entities) {
            for &i in statics.get(&origin).into_iter().flatten() {
                let Found { at, parameter, ref locations, .. } = self.all[i];
                if repeated.contains(&(function, at)) { continue }
                self.all.push(Found { at, owner: Some(Owner { function, base: FrameBase::Unknown, block: None }), abstracted: None, parameter, locations: locations.clone() });
            }
        }
    }

    /// The variables of a function are together, and in the order of the source.
    pub fn finish(mut self, entities: &Entities, types: &Types, output: &mut Output) {
        let first_block = output.ranges.len() as u32;
        let mut starts = vec![first_block];
        for block in &self.blocks {
            output.ranges.extend(block);
            starts.push(output.ranges.len() as u32);
        }
        self.all.sort_by_key(|variable| variable.owner.map(|owner| owner.function));
        for Found { at, owner, parameter, locations, .. } in self.all {
            let name = if owner.is_some() { entities.own_name(at, output) } else { entities.full_name(at, output) };
            let (first_range, end) = owner.and_then(|owner| owner.block).map_or((0, 0), |block| (starts[block], starts[block + 1]));
            output.variables.push(Variable {
                function: owner.map_or(NONE, |owner| owner.function as u32), name, of: types.index_of(entities.type_of(at)), parameter: parameter.into(),
                first_location: output.locations.len() as u32, locations: locations.len() as u32, first_range, ranges: end - first_range,
            });
            output.locations.extend(locations);
        }
    }
}
