//! Reads DWARF for gander, as WebAssembly. TypeScript gives the bytes of each section, calls `read`,
//! and copies the tables of the result out of the memory. `../readModule.ts` is the other side.
mod attributes;
mod dwarf;
mod entities;
mod functions;
mod lines;
mod output;
mod types;
mod unit;
mod variables;

use output::Output;
use std::cell::RefCell;

/// The sections in the order that TypeScript uses. The one after them has the ranges of code.
const SECTIONS: [&str; 13] = [
    ".debug_info", ".debug_abbrev", ".debug_str", ".debug_line", ".debug_line_str", ".debug_str_offsets",
    ".debug_addr", ".debug_ranges", ".debug_rnglists", ".debug_aranges", ".debug_types", ".debug_loc", ".debug_loclists",
];

thread_local! {
    static INPUT: RefCell<Vec<Vec<u8>>> = RefCell::new(vec![Vec::new(); SECTIONS.len() + 1]);
}

/// Gives the place where the bytes of a section go.
#[unsafe(no_mangle)]
pub extern "C" fn allocate(section: usize, size: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|input| {
        input[section] = vec![0; size];
        input[section].as_mut_ptr()
    })
}

/// Reads everything. The result is a list of tables, each one with its place and its size in bytes.
#[unsafe(no_mangle)]
pub extern "C" fn read() -> *const u32 {
    INPUT.with_borrow(|input| {
        let mut output = Output::default();
        let code = input[SECTIONS.len()].chunks_exact(8).map(|bytes| u64::from_le_bytes(bytes.try_into().unwrap())).collect::<Vec<_>>();
        let section = |name: &str| SECTIONS.iter().position(|known| *known == name).map_or(&[][..], |index| &input[index]);
        dwarf::read(section, &code, &mut output);
        output.finish()
    })
}
