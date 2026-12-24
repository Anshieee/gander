//! The .dwo files, where a compiler puts most of the debug information so that the linker does not read it.
//! A program keeps a small unit for each one. A .dwp file has many .dwo files together.
use crate::attributes::{Before, Source};
use crate::dwarf::{File, Reader, each_unit};
use crate::lines::Files;
use crate::output::Output;
use crate::unit::Contents;
use gimli::{Dwarf, DwarfPackage, EndianSlice, LittleEndian, Reader as _, Unit, UnitType};
use std::collections::HashMap;

/// The unit that a program keeps for a .dwo file.
struct Skeleton<'a> { unit: Unit<Reader<'a>>, name: Reader<'a>, found: bool }

/// The skeletons, by the number that they share with their .dwo file.
#[derive(Default)]
pub struct Skeletons<'a> { by_id: HashMap<u64, Skeleton<'a>>, order: Vec<u64> }

impl<'a> Skeletons<'a> {
    /// Keeps the unit if it is a skeleton.
    pub fn add(&mut self, dwarf: &Dwarf<Reader<'a>>, unit: Unit<Reader<'a>>) -> gimli::Result<()> {
        let (Some(id), Some(name)) = (unit.dwo_id, unit.dwo_name()?) else { return Ok(()) };
        let name = dwarf.attr_string(&unit, name)?;
        if !name.is_empty() && self.by_id.insert(id.0, Skeleton { unit, name, found: false }).is_none() { self.order.push(id.0) }
        Ok(())
    }

    /// Says which files are missing. `count`: how many units the program has.
    pub fn finish(self, count: usize, output: &mut Output) {
        let missing = self.order.iter().map(|id| &self.by_id[id]).filter(|skeleton| !skeleton.found).collect::<Vec<_>>();
        for Skeleton { unit, name, .. } in &missing {
            let folder = unit.comp_dir.map_or(&[][..], |folder| folder.slice());
            let file = (output.string(folder), output.string(name.slice()));
            output.split_files.push(file);
        }
        if !missing.is_empty() { output.problem(format!("{} of {count} units have their functions in separate .dwo files that gander did not find", missing.len())) }
    }
}

/// Reads the units of a .dwo or a .dwp file that belong to the program. `before`: the bytes of the files that were read.
pub fn read_split<'a>(file: &File<'a>, program: &Dwarf<Reader<'a>>, skeletons: &mut Skeletons<'a>, before: &mut Before, code: &[u64], contents: &mut Contents<'a>, output: &mut Output) {
    let parts = match parts_of(file, program) {
        Ok(parts) => parts,
        Err(error) => return output.problem(format!("a .dwp file cannot be read: {error}")),
    };
    let mut is_used = false; // a file of another program can have the same name
    for dwarf in parts {
        each_unit(&dwarf, output, |header, output| {
            let mut unit = dwarf.unit(header)?;
            let Some(skeleton) = unit.dwo_id.and_then(|id| skeletons.by_id.get_mut(&id.0)) else {
                let (UnitType::Type { type_signature, .. } | UnitType::SplitType { type_signature, .. }) = unit.header.type_() else { return Ok(()) };
                if contents.has_type(type_signature) { return Ok(()) }
                let mut files = Files::new(&dwarf, &unit);
                return contents.read(&Source { dwarf: &dwarf, unit: &unit, before: *before }, code, &mut files, output);
            };
            if skeleton.found { return Ok(()) } // a .dwo and a .dwp can have the same unit
            skeleton.found = true;
            is_used = true;
            unit.copy_relocated_attributes(&skeleton.unit);
            // The program has the names of the files, next to the lines.
            let mut files = if unit.line_program.is_some() { Files::new(&dwarf, &unit) } else { Files::new(program, &skeleton.unit) };
            contents.read(&Source { dwarf: &dwarf, unit: &unit, before: *before }, code, &mut files, output)
        });
        *before = before.and(Before::of(&dwarf));
    }
    if !is_used { output.problem("a .dwo or .dwp file is not from this build of the program".into()) }
}

/// A .dwp file has an index with the parts of each unit.
fn parts_of<'a>(file: &File<'a>, program: &Dwarf<Reader<'a>>) -> gimli::Result<Vec<Dwarf<Reader<'a>>>> {
    if file.section(gimli::SectionId::DebugCuIndex).is_empty() {
        let mut dwarf = file.dwarf();
        dwarf.make_dwo(program);
        return Ok(vec![dwarf]);
    }
    let package = DwarfPackage::load(|id| Ok::<_, gimli::Error>(file.section(id)), EndianSlice::new(&[], LittleEndian))?;
    let units = (1..=package.cu_index.unit_count()).map(|index| package.cu_sections(index, program));
    units.chain((1..=package.tu_index.unit_count()).map(|index| package.tu_sections(index, program))).collect()
}
