use crate::dwarf::{Reader, is_code};
use crate::output::{NONE, Output, Row};
use gimli::{Dwarf, Unit};
use std::collections::{BTreeMap, HashMap};

/// The source files of one unit, by the numbers that the unit uses.
pub struct Files<'a, 'u> {
    dwarf: &'u Dwarf<Reader<'a>>,
    unit: &'u Unit<Reader<'a>>,
    known: HashMap<u64, u32>,
}

impl<'a, 'u> Files<'a, 'u> {
    pub fn new(dwarf: &'u Dwarf<Reader<'a>>, unit: &'u Unit<Reader<'a>>) -> Self {
        Self { dwarf, unit, known: HashMap::new() }
    }

    /// The string with the whole path of a file.
    pub fn path(&mut self, number: u64, output: &mut Output) -> u32 {
        if let Some(&path) = self.known.get(&number) { return path }
        let path = self.join(number).map_or(NONE, |path| output.string(&path));
        self.known.insert(number, path);
        path
    }

    fn join(&self, number: u64) -> Option<Vec<u8>> {
        let header = self.unit.line_program.as_ref()?.header();
        let file = header.file(number)?;
        let mut path = self.unit.comp_dir.map_or(Vec::new(), |folder| folder.slice().to_vec());
        for part in [file.directory(header), Some(file.path_name())].into_iter().flatten() {
            let part = self.dwarf.attr_string(self.unit, part).ok()?;
            if part.starts_with(b"/") { path.clear() } else if !path.is_empty() && !path.ends_with(b"/") { path.push(b'/') }
            path.extend(part.slice());
        }
        Some(path)
    }
}

/// The rows of all units. Each sequence has the rows of code that is in one piece.
#[derive(Default)]
pub struct Lines {
    /// The ones of code that their unit says that it has.
    own: Vec<Vec<Row>>,
    others: Vec<Vec<Row>>,
}

impl Lines {
    pub fn read<'a>(&mut self, dwarf: &Dwarf<Reader<'a>>, unit: &Unit<Reader<'a>>, code: &[u64], files: &mut Files, output: &mut Output) -> gimli::Result<()> {
        let Some(program) = unit.line_program.clone() else { return Ok(()) };
        // These have what several units share, and point to the lines of one of them. `dwz` makes thousands of them for one table.
        if unit.entries().next_dfs().ok().flatten().is_some_and(|entry| matches!(entry.tag(), gimli::DW_TAG_partial_unit | gimli::DW_TAG_type_unit)) { return Ok(()) }
        // The linker keeps one copy of an inline function, and the lines of the other copies can point to it too.
        let mut own = Vec::new();
        if let Ok(mut ranges) = dwarf.unit_ranges(unit) { while let Ok(Some(range)) = ranges.next() { own.push((range.begin, range.end)) } }
        own.sort_unstable();
        let is_own = |address| own.partition_point(|&(start, _)| start <= address).checked_sub(1).is_some_and(|before| address < own[before].1);

        let mut rows = program.rows();
        let mut sequence: Vec<Row> = Vec::new();
        while let Some((_, row)) = rows.next_row()? {
            let line = row.line().map_or(0, |line| line.get() as u32);
            let file = if row.end_sequence() || line == 0 { NONE } else { files.path(row.file_index(), output) };
            // Of several rows with the same address, the last one is where the code really starts.
            if sequence.last().is_some_and(|last| last.address == row.address()) { sequence.pop(); }
            if sequence.last().is_none_or(|last| (last.file, last.line) != (file, line)) { sequence.push(Row { address: row.address(), file, line }) }
            if row.end_sequence() {
                let sequence = std::mem::take(&mut sequence);
                let start = sequence[0].address;
                if is_code(code, start) { if is_own(start) { self.own.push(sequence) } else { self.others.push(sequence) } }
            }
        }
        Ok(())
    }

    /// The rows are in order of address, so only one sequence counts for the same code.
    pub fn finish(self, output: &mut Output) {
        let mut all: BTreeMap<u64, Vec<Row>> = BTreeMap::new();
        for sequence in self.own.into_iter().chain(self.others) {
            let [Row { address: start, .. }, .., Row { address: end, .. }] = sequence[..] else { continue };
            let is_free = all.range(..end).next_back().is_none_or(|(_, before)| before.last().is_none_or(|last| last.address <= start));
            if is_free { all.insert(start, sequence); }
        }
        // One can start where the last one ended. The reader of the rows takes the last of two with the same address.
        output.rows = all.into_values().flatten().collect();
    }
}
