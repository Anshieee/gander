use crate::attributes::{Entry, Source, flag, number};
use crate::calls::{add_argument, add_call};
use crate::entities::{Entities, Entity};
use crate::functions::Functions;
use crate::lines::Files;
use crate::output::{NONE, Output};
use crate::shared::Shared;
use crate::types::{Types, is_type};
use crate::places::{FrameBase, frame_base};
use crate::variables::{Owner, Variables};
use gimli::{AttributeValue, DebugTypeSignature, DwTag, UnitType};

/// What the entries of one or more units say. Entries of other units cannot point to them after `finish`.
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
    function: Option<Owner>,
    /// The function when it is not one with code, but the description that several copies of it share.
    abstracted: Option<usize>,
    /// Where the places of the code count from. A function that was copied into another one uses those of the other one.
    base: Option<FrameBase>,
    /// The function is only announced, as the methods in a class are.
    announced: bool,
    /// The call that the entry describes.
    call: Option<usize>,
    /// The type that the entry is a part of.
    owner: Option<usize>,
}

impl<'a> Contents<'a> {
    pub fn read(&mut self, source: &Source<'a, '_>, code: &[u64], files: &mut Files, output: &mut Output) -> gimli::Result<()> {
        if let UnitType::Type { type_signature, type_offset } | UnitType::SplitType { type_signature, type_offset } = source.unit.header.type_() {
            if let Some(at) = source.place(type_offset) { self.entities.add_signature(type_signature.0, at) }
        }
        self.entities.start_unit();
        let mut open: Vec<(isize, Around)> = Vec::new();
        let mut entries = source.unit.entries();
        while let Some(entry) = entries.next_dfs()? {
            while open.last().is_some_and(|&(depth, _)| depth >= entry.depth()) { open.pop(); }
            let around = open.last().map_or(Around::default(), |&(_, around)| around);
            // Nothing points to them: the function with the code has its own. They are half of the entries of a large program of C++.
            if around.announced && entry.tag() == gimli::DW_TAG_formal_parameter { continue }
            let Some(at) = source.place(entry.offset()) else { continue };
            let inside = self.read_entry(source, at, entry, around, code, files, output)?;
            if entry.has_children() { open.push((entry.depth(), inside)) }
        }
        Ok(())
    }

    /// The type of a unit was read, because several .dwo files can have the same one.
    pub fn has_type(&self, signature: DebugTypeSignature) -> bool { self.entities.has_signature(signature.0) }

    /// Reads one entry, and says what is around the ones inside it.
    #[allow(clippy::too_many_arguments)]
    fn read_entry(
        &mut self, source: &Source<'a, '_>, at: usize, entry: &Entry<'a>, around: Around, code: &[u64], files: &mut Files, output: &mut Output,
    ) -> gimli::Result<Around> {
        let tag = entry.tag();
        let mut inside = Around { owner: None, announced: tag == gimli::DW_TAG_subprogram && flag(entry, gimli::DW_AT_declaration), ..around };
        if is_scope(tag) { inside.scope = Some(at) }
        if is_type(tag) || is_scope(tag) || matches!(tag, gimli::DW_TAG_member | gimli::DW_TAG_inheritance | gimli::DW_TAG_enumerator | gimli::DW_TAG_formal_parameter | gimli::DW_TAG_variable) {
            self.entities.add(at, describe(source, entry, around.scope, files, output));
        }
        if let Some(owner) = around.owner { self.types.add_child(owner, at, entry) }
        match tag {
            _ if is_type(tag) => inside.owner = Some(self.types.add(at, entry)),
            // The alternatives of a Rust enum are members too.
            gimli::DW_TAG_variant_part | gimli::DW_TAG_variant => inside.owner = around.owner,
            gimli::DW_TAG_subprogram => {
                let function = self.functions.add(source, at, entry, code)?;
                inside.function = function.map(|function| {
                    let base = match entry.attr_value(gimli::DW_AT_frame_base) {
                        Some(AttributeValue::Exprloc(expression)) => frame_base(source, expression),
                        _ => FrameBase::Unknown,
                    };
                    Owner { function, base, block: None }
                });
                inside.base = inside.function.map(|owner| owner.base);
                inside.abstracted = if inside.function.is_none() { Some(at) } else { None };
            }
            // Its variables belong to another function, whose code the compiler copied here.
            gimli::DW_TAG_inlined_subroutine => inside.function = None,
            // Its variables exist only in its code.
            gimli::DW_TAG_lexical_block | gimli::DW_TAG_try_block | gimli::DW_TAG_catch_block => if let Some(owner) = &mut inside.function {
                owner.block = self.variables.add_block(source, entry, code)?.or(owner.block);
            },
            gimli::DW_TAG_call_site | gimli::DW_TAG_GNU_call_site => inside.call = add_call(source, entry, around.base.unwrap_or(FrameBase::Unknown), code, output)?,
            gimli::DW_TAG_call_site_parameter | gimli::DW_TAG_GNU_call_site_parameter => if let Some(call) = around.call {
                add_argument(source, entry, call, around.base.unwrap_or(FrameBase::Unknown), output);
            },
            gimli::DW_TAG_unspecified_parameters => if let Some(Owner { function, .. }) = around.function { self.functions.set_variadic(function) },
            gimli::DW_TAG_formal_parameter | gimli::DW_TAG_variable => self.variables.add(source, at, entry, around.function, around.abstracted, code, output)?,
            _ => {}
        }
        Ok(inside)
    }

    /// Names and types can be in any unit, so they are only known at the end.
    pub fn finish(mut self, shared: &mut Shared, output: &mut Output) {
        let first_function = output.functions.len() as u32;
        self.entities.sort();
        self.types.keep_whole(&self.entities);
        self.types.finish(&self.entities, shared, output);
        self.variables.share(&self.functions, &self.entities);
        self.functions.finish(&self.entities, &self.types, output);
        self.variables.finish(&self.entities, &self.types, first_function, output);
    }
}

fn describe<'a>(source: &Source<'a, '_>, entry: &Entry<'a>, parent: Option<usize>, files: &mut Files, output: &mut Output) -> Entity<'a> {
    let file = match entry.attr_value(gimli::DW_AT_decl_file) {
        Some(AttributeValue::FileIndex(index)) => Some(index),
        value => value.and_then(|value| value.udata_value()),
    };
    Entity {
        tag: entry.tag(),
        name: entry.attr_value(gimli::DW_AT_name).and_then(|name| source.dwarf.attr_string(source.unit, name).ok()).map(|name| name.slice()),
        parent,
        declaration: source.link(entry, gimli::DW_AT_specification).or_else(|| source.link(entry, gimli::DW_AT_abstract_origin)),
        whole: source.link(entry, gimli::DW_AT_signature),
        kind: source.link(entry, gimli::DW_AT_type),
        file: file.map_or(NONE, |index| files.path(index, output)),
        line: number(entry, gimli::DW_AT_decl_line).unwrap_or(0) as u32,
    }
}

fn is_scope(tag: DwTag) -> bool {
    matches!(tag, gimli::DW_TAG_subprogram | gimli::DW_TAG_namespace | gimli::DW_TAG_module | gimli::DW_TAG_class_type
        | gimli::DW_TAG_structure_type | gimli::DW_TAG_union_type | gimli::DW_TAG_enumeration_type | gimli::DW_TAG_interface_type)
}
