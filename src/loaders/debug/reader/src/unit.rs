use crate::attributes::{Entry, link, number};
use crate::dwarf::Reader;
use crate::entities::{Entities, Entity};
use crate::functions::Functions;
use crate::lines::Files;
use crate::output::{NONE, Output};
use crate::types::{Types, is_type};
use crate::variables::{FrameBase, Variables, frame_base};
use gimli::{AttributeValue, Dwarf, DwTag, Unit};

/// What the entries of all units say.
#[derive(Default)]
pub struct Contents<'a> {
    entities: Entities<'a>,
    functions: Functions,
    types: Types,
    variables: Variables,
}

/// What is around an entry.
#[derive(Clone, Copy, Default)]
struct Around {
    /// The closest entry that is part of names.
    scope: Option<usize>,
    /// The function that the variables belong to.
    function: Option<(usize, FrameBase)>,
    /// The type that the entry is a part of.
    owner: Option<usize>,
}

impl<'a> Contents<'a> {
    pub fn read(&mut self, dwarf: &Dwarf<Reader<'a>>, unit: &Unit<Reader<'a>>, code: &[u64], files: &mut Files, output: &mut Output) -> gimli::Result<()> {
        if let gimli::UnitType::Type { type_signature, type_offset } = unit.header.type_() {
            if let Some(at) = type_offset.to_debug_info_offset(&unit.header) { self.entities.add_signature(type_signature.0, at.0) }
        }
        let mut open: Vec<(isize, Around)> = Vec::new();
        let mut entries = unit.entries();
        while let Some(entry) = entries.next_dfs()? {
            while open.last().is_some_and(|&(depth, _)| depth >= entry.depth()) { open.pop(); }
            let around = open.last().map_or(Around::default(), |&(_, around)| around);
            let Some(at) = entry.offset().to_debug_info_offset(&unit.header) else { continue };
            let inside = self.read_entry(dwarf, unit, at.0, entry, around, code, files, output)?;
            if entry.has_children() { open.push((entry.depth(), inside)) }
        }
        Ok(())
    }

    /// Reads one entry, and says what is around the ones inside it.
    #[allow(clippy::too_many_arguments)]
    fn read_entry(
        &mut self, dwarf: &Dwarf<Reader<'a>>, unit: &Unit<Reader<'a>>, at: usize, entry: &Entry<'a>, around: Around, code: &[u64], files: &mut Files, output: &mut Output,
    ) -> gimli::Result<Around> {
        let tag = entry.tag();
        let mut inside = Around { owner: None, ..around };
        if is_scope(tag) { inside.scope = Some(at) }
        if is_type(tag) || is_scope(tag) || matches!(tag, gimli::DW_TAG_member | gimli::DW_TAG_inheritance | gimli::DW_TAG_enumerator | gimli::DW_TAG_formal_parameter | gimli::DW_TAG_variable) {
            self.entities.add(at, describe(dwarf, unit, entry, around.scope, files, output));
        }
        if let Some(owner) = around.owner { self.types.add_child(owner, at, entry) }
        match tag {
            _ if is_type(tag) => inside.owner = Some(self.types.add(at, entry)),
            // The alternatives of a Rust enum are members too.
            gimli::DW_TAG_variant_part | gimli::DW_TAG_variant => inside.owner = around.owner,
            gimli::DW_TAG_subprogram => {
                let function = self.functions.add(dwarf, unit, at, entry, code)?;
                inside.function = function.map(|function| (function, frame_base(unit.encoding(), entry)));
            }
            // Its variables belong to another function, whose code the compiler copied here.
            gimli::DW_TAG_inlined_subroutine => inside.function = None,
            gimli::DW_TAG_unspecified_parameters => if let Some((function, _)) = around.function { self.functions.set_variadic(function) },
            gimli::DW_TAG_formal_parameter | gimli::DW_TAG_variable => self.variables.add(dwarf, unit, at, entry, around.function, code)?,
            _ => {}
        }
        Ok(inside)
    }

    /// Names and types can be in any unit, so they are only known at the end.
    pub fn finish(self, output: &mut Output) {
        self.types.finish(&self.entities, output);
        self.functions.finish(&self.entities, &self.types, output);
        self.variables.finish(&self.entities, &self.types, output);
    }
}

fn describe<'a>(dwarf: &Dwarf<Reader<'a>>, unit: &Unit<Reader<'a>>, entry: &Entry<'a>, parent: Option<usize>, files: &mut Files, output: &mut Output) -> Entity<'a> {
    let file = match entry.attr_value(gimli::DW_AT_decl_file) {
        Some(AttributeValue::FileIndex(index)) => Some(index),
        value => value.and_then(|value| value.udata_value()),
    };
    Entity {
        tag: entry.tag(),
        name: entry.attr_value(gimli::DW_AT_name).and_then(|name| dwarf.attr_string(unit, name).ok()).map(|name| name.slice()),
        parent,
        declaration: link(unit, entry, gimli::DW_AT_specification).or_else(|| link(unit, entry, gimli::DW_AT_abstract_origin)),
        kind: link(unit, entry, gimli::DW_AT_type),
        file: file.map_or(NONE, |index| files.path(index, output)),
        line: number(entry, gimli::DW_AT_decl_line).unwrap_or(0) as u32,
    }
}

fn is_scope(tag: DwTag) -> bool {
    matches!(tag, gimli::DW_TAG_subprogram | gimli::DW_TAG_namespace | gimli::DW_TAG_module | gimli::DW_TAG_class_type
        | gimli::DW_TAG_structure_type | gimli::DW_TAG_union_type | gimli::DW_TAG_enumeration_type | gimli::DW_TAG_interface_type)
}
