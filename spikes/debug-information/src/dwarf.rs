use crate::counts::Counts;
use anyhow::Result;
use gimli::{Dwarf, EndianSlice, LittleEndian, Section, SectionId, UnitHeader};
use object::{Object, ObjectSection};

type Reader<'a> = EndianSlice<'a, LittleEndian>;

fn name_of(known: Option<&'static str>, code: u16) -> String {
    known.map_or_else(|| format!("unknown {code:#x}"), String::from)
}

fn unit(counts: &mut Counts, dwarf: &Dwarf<Reader>, header: UnitHeader<Reader>) -> gimli::Result<()> {
    counts.add("unit", format!("version {}", header.version()), header.length_including_self());
    let unit = dwarf.unit(header)?;
    let mut entries = unit.entries_raw(None)?;
    while !entries.is_empty() {
        let Some(abbreviation) = entries.read_abbreviation()? else { continue };
        let tag = abbreviation.tag();
        counts.code("entry", tag.0, 0, || name_of(tag.static_string(), tag.0));
        for spec in abbreviation.attributes() {
            let (name, form) = (spec.name(), spec.form());
            let start = entries.next_offset();
            let attribute = entries.read_attribute(*spec)?;
            let size = entries.next_offset().0 - start.0;
            counts.code("attribute", name.0, size, || name_of(name.static_string(), name.0));
            counts.code("form", form.0, size, || name_of(form.static_string(), form.0));
            if let gimli::AttributeValue::Exprloc(expression) = attribute.value() {
                let mut ops = expression.operations(unit.encoding());
                loop {
                    match ops.next() {
                        Ok(Some(_)) => counts.code("expression", 0, 0, || "operation".into()),
                        Ok(None) => break,
                        Err(error) => { counts.add("failed: expression", error, expression.0.len()); break }
                    }
                }
            }
        }
    }
    if let Some(program) = unit.line_program.clone() {
        let mut rows = program.rows();
        while rows.next_row()?.is_some() { counts.code("line", 0, 0, || "row".into()) }
    }
    Ok(())
}

pub fn report(data: &[u8]) -> Result<Counts> {
    let file = object::File::parse(data)?;
    let mut counts = Counts::default();
    let mut known = Vec::new();
    let dwarf = Dwarf::load(|id: SectionId| -> Result<Reader> {
        let section = file.section_by_name(id.name());
        known.push(section.as_ref().map(|section| section.index()));
        Ok(EndianSlice::new(section.map_or(Ok(&[][..]), |section| section.data())?, LittleEndian))
    })?;
    for section in file.sections() {
        let name = section.name()?;
        if !name.contains("debug") && !name.contains("apple") { continue }
        let group = if known.contains(&Some(section.index())) { "section" } else { "section not loaded by Dwarf::load" };
        counts.add(group, name, section.size() as usize);
    }
    let mut units = dwarf.units();
    loop {
        let offset = dwarf.debug_info.reader().len();
        match units.next() {
            Ok(None) => break,
            Err(error) => { counts.add("stopped early: units", error, offset); break }
            Ok(Some(header)) => if let Err(error) = unit(&mut counts, &dwarf, header) {
                counts.add("stopped early: unit", error, header.length_including_self());
            },
        }
    }
    Ok(counts)
}
