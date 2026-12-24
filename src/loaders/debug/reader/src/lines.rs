use crate::dwarf::{Reader, is_code};
use crate::output::{NONE, Output, Row};
use gimli::{Dwarf, Unit};
use std::collections::HashMap;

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
pub struct Lines { sequences: Vec<Vec<Row>> }

impl Lines {
    pub fn read<'a>(&mut self, unit: &Unit<Reader<'a>>, code: &[u64], files: &mut Files, output: &mut Output) -> gimli::Result<()> {
        let Some(program) = unit.line_program.clone() else { return Ok(()) };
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
                if is_code(code, sequence[0].address) { self.sequences.push(sequence) }
            }
        }
        Ok(())
    }

    pub fn finish(mut self, output: &mut Output) {
        self.sequences.sort_by_key(|sequence| sequence[0].address);
        // One can start where the last one ended. The reader of the rows takes the last of two with the same address.
        output.rows = self.sequences.concat();
    }
}
