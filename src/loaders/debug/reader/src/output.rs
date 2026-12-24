use std::collections::HashMap;

/// No file, or no name.
pub const NONE: u32 = u32::MAX;

pub struct Function { pub name: u32, pub file: u32, pub line: u32, pub first_range: u32, pub ranges: u32 }

/// A place in the source, for the code from this address up to the next row. A row without a file ends the code.
#[derive(Clone, Copy, PartialEq)]
pub struct Row { pub address: u64, pub file: u32, pub line: u32 }

/// The tables that TypeScript reads. All numbers are little endian.
#[derive(Default)]
pub struct Output {
    pub functions: Vec<Function>,
    pub ranges: Vec<(u64, u64)>,
    pub rows: Vec<Row>,
    text: Vec<u8>,
    /// The start of each string, and at the end the end of the last one.
    starts: Vec<u32>,
    known: HashMap<Vec<u8>, u32>,
    problems: Vec<u32>,
}

impl Output {
    /// The number of a string. Equal strings have the same one.
    pub fn string(&mut self, text: &[u8]) -> u32 {
        if let Some(&index) = self.known.get(text) { return index }
        let index = self.starts.len() as u32;
        self.starts.push(self.text.len() as u32);
        self.text.extend(text);
        self.known.insert(text.to_vec(), index);
        index
    }

    pub fn problem(&mut self, text: String) {
        let index = self.string(text.as_bytes());
        self.problems.push(index);
    }

    /// The tables: functions, ranges, rows, text, starts of strings, and problems.
    pub fn finish(mut self) -> *const u32 {
        self.starts.push(self.text.len() as u32);
        let functions = self.functions.iter().flat_map(|f| [f.name, f.file, f.line, f.first_range, f.ranges]).flat_map(u32::to_le_bytes).collect();
        let ranges = self.ranges.iter().flat_map(|&(start, end)| [start, end]).flat_map(u64::to_le_bytes).collect();
        let rows = self.rows.iter().flat_map(|row| [row.address, u64::from(row.file) | u64::from(row.line) << 32]).flat_map(u64::to_le_bytes).collect();
        let numbers = |list: Vec<u32>| list.into_iter().flat_map(u32::to_le_bytes).collect::<Vec<u8>>();
        let tables = [functions, ranges, rows, self.text, numbers(self.starts), numbers(self.problems)];
        let places = tables.map(|table| { let table = table.leak(); [table.as_ptr() as u32, table.len() as u32] });
        Box::leak(Box::new(places)).as_flattened().as_ptr()
    }
}
