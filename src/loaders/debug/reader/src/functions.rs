use crate::dwarf::is_code;
use crate::attributes::Entry;
use crate::dwarf::Reader;
use crate::entities::Entities;
use crate::output::{Function, Output};
use crate::types::Types;
use gimli::{Dwarf, Unit};

/// The functions that have code, with their place in .debug_info.
#[derive(Default)]
pub struct Functions { all: Vec<Found> }

struct Found { at: usize, ranges: Vec<(u64, u64)>, variadic: bool }

impl Functions {
    /// The number of the function, or None when the file has no code for it.
    pub fn add<'a>(&mut self, dwarf: &Dwarf<Reader<'a>>, unit: &Unit<Reader<'a>>, at: usize, entry: &Entry<'a>, code: &[u64]) -> gimli::Result<Option<usize>> {
        let mut ranges = Vec::new();
        let mut all = dwarf.die_ranges(unit, entry)?;
        while let Some(range) = all.next()? {
            if range.begin < range.end && is_code(code, range.begin) { ranges.push((range.begin, range.end)) }
        }
        if ranges.is_empty() { return Ok(None) }
        self.all.push(Found { at, ranges, variadic: false });
        Ok(Some(self.all.len() - 1))
    }

    pub fn set_variadic(&mut self, function: usize) { self.all[function].variadic = true }

    pub fn finish(self, entities: &Entities, types: &Types, output: &mut Output) {
        for Found { at, ranges, variadic } in self.all {
            let (file, line) = entities.declared_at(at);
            let function = Function {
                name: entities.full_name(at, output),
                file, line,
                first_range: output.ranges.len() as u32,
                ranges: ranges.len() as u32,
                returns: types.index_of(entities.type_of(at)),
                variadic: variadic.into(),
            };
            output.functions.push(function);
            output.ranges.extend(ranges);
        }
    }
}
