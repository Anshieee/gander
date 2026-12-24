use crate::functions::Functions;
use crate::lines::{Files, Lines};
use crate::output::Output;
use gimli::{Dwarf, EndianSlice, LittleEndian, Reader as _, SectionId, UnitHeader};

pub type Reader<'a> = EndianSlice<'a, LittleEndian>;

pub fn read<'a>(section: impl Fn(&str) -> &'a [u8], code: &[u64], output: &mut Output) {
    let Ok(dwarf) = Dwarf::load(|id: SectionId| Ok::<_, std::convert::Infallible>(EndianSlice::new(section(id.name()), LittleEndian)));
    let mut functions = Functions::default();
    let mut lines = Lines::default();
    let mut split = 0;
    let mut units = dwarf.units();
    loop {
        match units.next() {
            Ok(None) => break,
            Ok(Some(header)) => {
                let at = header.offset().0;
                match read_unit(&dwarf, header, code, &mut functions, &mut lines, output) {
                    Ok(Contents::Here) => {}
                    Ok(Contents::InAnotherFile) => split += 1,
                    Err(error) => output.problem(format!("the unit at {at:#x} of .debug_info was read only in part: {error}")),
                }
            }
            Err(error) => {
                output.problem(format!("the units of .debug_info after the first {} cannot be read: {error}", functions.units));
                break;
            }
        }
    }
    if split > 0 { output.problem(format!("{split} of {} units have their functions in a separate .dwo file", functions.units)) }
    functions.finish(output);
    lines.finish(output);
}

enum Contents { Here, InAnotherFile }

fn read_unit<'a>(
    dwarf: &Dwarf<Reader<'a>>, header: UnitHeader<Reader<'a>>, code: &[u64], functions: &mut Functions<'a>, lines: &mut Lines, output: &mut Output,
) -> gimli::Result<Contents> {
    functions.units += 1;
    let unit = dwarf.unit(header)?;
    let mut files = Files::new(dwarf, &unit);
    // A mistake in the entries does not affect the lines.
    let entries = functions.read(dwarf, &unit, code, &mut files, output);
    lines.read(&unit, code, &mut files, output)?;
    entries?;
    Ok(if unit.dwo_name()?.is_some_and(|name| dwarf.attr_string(&unit, name).is_ok_and(|name| !name.is_empty())) { Contents::InAnotherFile } else { Contents::Here })
}

/// Linkers keep the entries of functions that they removed, with an address where there is no code.
pub fn is_code(code: &[u64], address: u64) -> bool {
    code.chunks_exact(2).any(|range| address >= range[0] && address < range[1])
}
