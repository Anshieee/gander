use crate::dwarf::{Reader, is_code};
use crate::lines::Files;
use crate::output::{Function, NONE, Output};
use gimli::{AttributeValue, DW_AT_abstract_origin, DW_AT_decl_file, DW_AT_decl_line, DW_AT_name, DW_AT_specification, Dwarf, DwTag, Unit};
use std::collections::HashMap;

/// Longer chains only happen in damaged files, which can also have circles.
const MAX_CHAIN: usize = 64;

/// Something that can be part of the full name of a function. Its key is its place in .debug_info.
struct Scope<'a> {
    tag: DwTag,
    name: Option<&'a [u8]>,
    parent: Option<usize>,
    /// The entry that has the name, when this one only adds the code.
    declaration: Option<usize>,
    file: u32,
    line: u32,
}

#[derive(Default)]
pub struct Functions<'a> {
    pub units: usize,
    scopes: HashMap<usize, Scope<'a>>,
    with_code: Vec<(usize, Vec<(u64, u64)>)>,
}

impl<'a> Functions<'a> {
    pub fn read(&mut self, dwarf: &Dwarf<Reader<'a>>, unit: &Unit<Reader<'a>>, code: &[u64], files: &mut Files, output: &mut Output) -> gimli::Result<()> {
        let mut entries = unit.entries();
        let mut open: Vec<(isize, usize)> = Vec::new(); // the scopes around the entry, with their depth
        while let Some(entry) = entries.next_dfs()? {
            while open.last().is_some_and(|&(depth, _)| depth >= entry.depth()) { open.pop(); }
            if !is_scope(entry.tag()) { continue }
            let Some(at) = entry.offset().to_debug_info_offset(&unit.header) else { continue };
            let number = |name| entry.attr_value(name).and_then(|value| value.udata_value());
            let declaration = [DW_AT_specification, DW_AT_abstract_origin].into_iter().find_map(|name| match entry.attr_value(name)? {
                AttributeValue::UnitRef(offset) => offset.to_debug_info_offset(&unit.header).map(|offset| offset.0),
                AttributeValue::DebugInfoRef(offset) => Some(offset.0),
                _ => None,
            });
            self.scopes.insert(at.0, Scope {
                tag: entry.tag(),
                name: entry.attr_value(DW_AT_name).and_then(|name| dwarf.attr_string(unit, name).ok()).map(|name| name.slice()),
                parent: open.last().map(|&(_, parent)| parent),
                declaration,
                file: match entry.attr_value(DW_AT_decl_file) {
                    Some(AttributeValue::FileIndex(index)) => files.path(index, output),
                    Some(value) => value.udata_value().map_or(NONE, |index| files.path(index, output)),
                    None => NONE,
                },
                line: number(DW_AT_decl_line).unwrap_or(0) as u32,
            });
            open.push((entry.depth(), at.0));
            if entry.tag() != gimli::DW_TAG_subprogram { continue }
            let mut ranges = Vec::new();
            let mut all = dwarf.die_ranges(unit, entry)?;
            while let Some(range) = all.next()? {
                if range.begin < range.end && is_code(code, range.begin) { ranges.push((range.begin, range.end)) }
            }
            if !ranges.is_empty() { self.with_code.push((at.0, ranges)) }
        }
        Ok(())
    }

    /// Names can be in any unit, so they are only known at the end.
    pub fn finish(self, output: &mut Output) {
        for (at, ranges) in &self.with_code {
            let mut name = Vec::new();
            self.write_name(*at, MAX_CHAIN, &mut name);
            let (file, line) = self.declared_at(*at);
            let function = Function {
                name: if name.is_empty() { NONE } else { output.string(&name) },
                file, line,
                first_range: output.ranges.len() as u32,
                ranges: ranges.len() as u32,
            };
            output.functions.push(function);
            output.ranges.extend(ranges);
        }
    }

    /// Writes a name such as `std::vector<int>::size`.
    fn write_name(&self, at: usize, chain: usize, name: &mut Vec<u8>) {
        let Some(scope) = self.scopes.get(&at).filter(|_| chain > 0) else { return };
        if let Some(declaration) = scope.declaration.filter(|at| self.scopes.contains_key(at)) { return self.write_name(declaration, chain - 1, name) }
        if let Some(parent) = scope.parent { self.write_name(parent, chain - 1, name) }
        let Some(own) = scope.name.or((scope.tag == gimli::DW_TAG_namespace).then_some(b"(anonymous namespace)")) else { return };
        if !name.is_empty() { name.extend(b"::") }
        name.extend(own);
    }

    /// The first place in the chain of declarations that has a file: where the code is, before where it is announced.
    fn declared_at(&self, mut at: usize) -> (u32, u32) {
        for _ in 0..MAX_CHAIN {
            let Some(scope) = self.scopes.get(&at) else { break };
            // An entry with only a line is in the file of its declaration.
            if scope.line != 0 {
                let mut from = scope;
                for _ in 0..MAX_CHAIN {
                    if from.file != NONE { return (from.file, scope.line) }
                    let Some(next) = from.declaration.and_then(|at| self.scopes.get(&at)) else { break };
                    from = next;
                }
            }
            let Some(declaration) = scope.declaration else { break };
            at = declaration;
        }
        (NONE, 0)
    }
}

fn is_scope(tag: DwTag) -> bool {
    matches!(tag, gimli::DW_TAG_subprogram | gimli::DW_TAG_namespace | gimli::DW_TAG_module | gimli::DW_TAG_class_type
        | gimli::DW_TAG_structure_type | gimli::DW_TAG_union_type | gimli::DW_TAG_enumeration_type | gimli::DW_TAG_interface_type)
}
