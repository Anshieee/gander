use crate::lines::{Files, Lines};
use crate::output::Output;
use crate::unit::Contents;
use gimli::{Dwarf, EndianSlice, LittleEndian, Reader as _, SectionId, UnitHeader};

pub type Reader<'a> = EndianSlice<'a, LittleEndian>;

pub fn read<'a>(section: impl Fn(&str) -> &'a [u8], code: &[u64], output: &mut Output) {
    let Ok(dwarf) = Dwarf::load(|id: SectionId| Ok::<_, std::convert::Infallible>(EndianSlice::new(section(id.name()), LittleEndian)));
    let mut contents = Contents::default();
    let mut lines = Lines::default();
    let mut read_units = |section: &str, next: &mut dyn FnMut() -> gimli::Result<Option<UnitHeader<Reader<'a>>>>| {
        let (mut count, mut split) = (0, 0);
        loop {
            match next() {
                Ok(None) => break,
                Ok(Some(header)) => {
                    let at = header.offset().0;
                    count += 1;
                    match read_unit(&dwarf, header, code, &mut contents, &mut lines, output) {
                        Ok(Unit::Whole) => {}
                        Ok(Unit::Split) => split += 1,
                        Err(error) => output.problem(format!("the unit at {at:#x} of {section} was read only in part: {error}")),
                    }
                }
                Err(error) => {
                    output.problem(format!("the units of {section} after the first {count} cannot be read: {error}"));
                    break;
                }
            }
        }
        if split > 0 { output.problem(format!("{split} of {count} units have their functions in a separate .dwo file")) }
    };
    let (mut units, mut type_units) = (dwarf.units(), dwarf.type_units());
    read_units(".debug_info", &mut || units.next());
    read_units(".debug_types", &mut || type_units.next());
    contents.finish(output);
    lines.finish(output);
}

/// Split: the functions and types are in a separate .dwo file.
enum Unit { Whole, Split }

fn read_unit<'a>(
    dwarf: &Dwarf<Reader<'a>>, header: UnitHeader<Reader<'a>>, code: &[u64], contents: &mut Contents<'a>, lines: &mut Lines, output: &mut Output,
) -> gimli::Result<Unit> {
    let unit = dwarf.unit(header)?;
    let mut files = Files::new(dwarf, &unit);
    // A mistake in the entries does not affect the lines.
    let entries = contents.read(dwarf, &unit, code, &mut files, output);
    lines.read(&unit, code, &mut files, output)?;
    entries?;
    Ok(if unit.dwo_name()?.is_some_and(|name| dwarf.attr_string(&unit, name).is_ok_and(|name| !name.is_empty())) { Unit::Split } else { Unit::Whole })
}

/// Linkers keep the entries of functions that they removed, with an address where there is no code.
pub fn is_code(code: &[u64], address: u64) -> bool {
    code.chunks_exact(2).any(|range| address >= range[0] && address < range[1])
}
