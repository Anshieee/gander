use crate::attributes::{Entry, Source};
use crate::entities::Entities;
use crate::output::{Function, Output};
use crate::types::Types;

/// The functions that have code, with their place in .debug_info.
#[derive(Default)]
pub struct Functions { all: Vec<Found> }

struct Found { at: usize, ranges: Vec<(u64, u64)>, variadic: bool }

impl Functions {
    /// The number of the function, or None when the file has no code for it.
    pub fn add<'a>(&mut self, source: &Source<'a, '_>, at: usize, entry: &Entry<'a>, code: &[u64]) -> gimli::Result<Option<usize>> {
        let ranges = source.code_of(entry, code)?;
        if ranges.is_empty() { return Ok(None) }
        self.all.push(Found { at, ranges, variadic: false });
        Ok(Some(self.all.len() - 1))
    }

    /// The functions whose code is a copy of what an entry describes, by their numbers.
    pub fn origins<'e>(&'e self, entities: &'e Entities) -> impl Iterator<Item = (usize, usize)> + 'e {
        self.all.iter().enumerate().filter_map(|(function, found)| Some((entities.origin_of(found.at)?, function)))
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
