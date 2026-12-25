use crate::SECTIONS;
use crate::attributes::{Before, Source};
use crate::lines::{Files, Lines};
use crate::output::Output;
use crate::shared::Shared;
use crate::split::{Skeletons, read_split};
use crate::unit::Contents;
use gimli::{DwForm, Dwarf, EndianSlice, LittleEndian, Reader as _, Section as _, SectionId, UnitHeader};

pub type Reader<'a> = EndianSlice<'a, LittleEndian>;

/// The sections of one file, in the order of `SECTIONS`.
pub struct File<'a> { pub sections: &'a [Vec<u8>] }

impl<'a> File<'a> {
    pub fn section(&self, id: SectionId) -> Reader<'a> {
        let bytes = SECTIONS.iter().position(|known| *known == id.name()).map_or(&[][..], |index| &self.sections[index]);
        EndianSlice::new(bytes, LittleEndian)
    }

    pub fn dwarf(&self) -> Dwarf<Reader<'a>> {
        let Ok(dwarf) = Dwarf::load(|id| Ok::<_, std::convert::Infallible>(self.section(id)));
        dwarf
    }
}

/// `split`: the .dwo and .dwp files.
pub fn read(program: &File, split: &[File], code: &[u64], output: &mut Output) {
    let dwarf = program.dwarf();
    let mut contents = Contents::default();
    let mut shared = Shared::default();
    // Then what a unit says is complete at its end, and its entries do not need to stay in the memory.
    let units_are_alone = split.is_empty() && !has_links_between_units(&dwarf);
    let info = std::iter::once(program).chain(split).map(|file| file.section(SectionId::DebugInfo).len()).sum();
    let mut before = Before { info: 0, types: info };
    let mut lines = Lines::default();
    let mut skeletons = Skeletons::default();
    let count = each_unit(&dwarf, output, |header, output| {
        let unit = dwarf.unit(header)?;
        let mut files = Files::new(&dwarf, &unit);
        // A mistake in the entries does not affect the lines.
        let entries = contents.read(&Source { dwarf: &dwarf, unit: &unit, before }, code, &mut files, output);
        if units_are_alone { std::mem::take(&mut contents).finish(&mut shared, output) }
        lines.read(&dwarf, &unit, code, &mut files, output)?;
        entries?;
        skeletons.add(&dwarf, unit)
    });
    before = before.and(Before::of(&dwarf));
    for file in split { read_split(file, &dwarf, &mut skeletons, &mut before, code, &mut contents, output) }
    skeletons.finish(count, output);
    contents.finish(&mut shared, output);
    shared.finish(output);
    lines.finish(output);
}

/// Reads all the units, and says how many there are. A mistake in one does not affect the others.
pub fn each_unit<'a>(dwarf: &Dwarf<Reader<'a>>, output: &mut Output, mut read: impl FnMut(UnitHeader<Reader<'a>>, &mut Output) -> gimli::Result<()>) -> usize {
    let mut total = 0;
    let mut read_units = |section: &str, next: &mut dyn FnMut() -> gimli::Result<Option<UnitHeader<Reader<'a>>>>| {
        let mut count = 0;
        loop {
            match next() {
                Ok(None) => break,
                Ok(Some(header)) => {
                    let at = header.offset().0;
                    count += 1;
                    if let Err(error) = read(header, output) { output.problem(format!("the unit at {at:#x} of {section} was read only in part: {error}")) }
                }
                Err(error) => {
                    output.problem(format!("the units of {section} after the first {count} cannot be read: {error}"));
                    break;
                }
            }
        }
        total += count;
    };
    let (mut units, mut type_units) = (dwarf.units(), dwarf.type_units());
    read_units(".debug_info", &mut || units.next());
    read_units(".debug_types", &mut || type_units.next());
    total
}

/// Linkers keep the entries of functions that they removed, with an address where there is no code.
pub fn is_code(code: &[u64], address: u64) -> bool {
    code.chunks_exact(2).any(|range| address >= range[0] && address < range[1])
}

impl Before {
    pub fn of(dwarf: &Dwarf<Reader>) -> Self { Before { info: dwarf.debug_info.reader().len(), types: dwarf.debug_types.reader().len() } }

    pub fn and(self, other: Before) -> Self { Before { info: self.info + other.info, types: self.types + other.types } }
}

/// Whether the entries can point to those of other units. The abbreviations have all the forms that the entries use.
fn has_links_between_units(dwarf: &Dwarf<Reader>) -> bool {
    let mut bytes = *dwarf.debug_abbrev.reader();
    let mut find = || -> gimli::Result<bool> {
        while !bytes.is_empty() {
            if bytes.read_uleb128()? == 0 { continue } // the end of the abbreviations of a unit
            let _tag = bytes.read_uleb128()?;
            let _has_children = bytes.read_u8()?;
            loop {
                let (name, form) = (bytes.read_uleb128()?, DwForm(bytes.read_uleb128_u16()?));
                match form {
                    DwForm(0) if name == 0 => break,
                    gimli::DW_FORM_ref_addr | gimli::DW_FORM_ref_sig8 | gimli::DW_FORM_indirect => return Ok(true),
                    gimli::DW_FORM_implicit_const => { bytes.read_sleb128()?; }
                    _ => {}
                }
            }
        }
        Ok(false)
    };
    find().unwrap_or(true)
}
