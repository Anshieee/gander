use crate::counts::Counts;
use anyhow::Result;
use ms_pdb::codeview::parser::Parser;
use ms_pdb::codeview::HasRestLen;
use ms_pdb::lines::{LineData, LinesSubsection, SubsectionKind};
use ms_pdb::syms::{SymData, SymIter};
use ms_pdb::tpi::TypeStream;
use ms_pdb::types::{TypeData, fields::Field};
use ms_pdb::Pdb;
use std::collections::BTreeMap;

/// The whole file in memory, so that the same code runs in WebAssembly.
struct Memory<'a>(&'a [u8]);

impl sync_file::ReadAt for Memory<'_> {
    fn read_at(&self, buf: &mut [u8], offset: u64) -> std::io::Result<usize> {
        let rest = self.0.get(offset as usize..).unwrap_or(&[]);
        let size = rest.len().min(buf.len());
        buf[..size].copy_from_slice(&rest[..size]);
        Ok(size)
    }
}

/// Bytes after the last field. CodeView pads with 0xf1..0xf3 or zeros, so those do not count.
fn meaningful(rest: &[u8]) -> bool {
    rest.len() > 3 || rest.iter().any(|b| !matches!(b, 0 | 0xf1..=0xf3))
}

fn symbols(counts: &mut Counts, group: &'static str, data: &[u8]) {
    let mut iter = SymIter::new(data);
    for sym in iter.by_ref() {
        let kind = format!("{:04x} {:?}", sym.kind.0, sym.kind);
        counts.add(group, &kind, sym.data.len() + 4);
        let mut p = Parser::new(sym.data);
        match SymData::from_parser(sym.kind, &mut p) {
            Ok(SymData::Unknown) => counts.add("not decoded: symbol", kind, sym.data.len()),
            Ok(_) if meaningful(p.peek_rest()) => counts.add("bytes left over: symbol", kind, p.peek_rest().len()),
            Ok(_) => {}
            Err(_) => counts.add("failed: symbol", kind, sym.data.len()),
        }
    }
    if iter.rest_len() > 0 { counts.add("stopped early", group, iter.rest_len()) }
}

fn fields(counts: &mut Counts, bytes: &[u8]) {
    let mut p = Parser::new(bytes);
    while !p.is_empty() {
        // Padding between fields. One byte at a time: the value can be wrong in a damaged file.
        if p.peek_rest()[0] >= 0xf0 { let _ = p.skip(1); continue }
        if p.len() < 2 { return counts.add("stopped early", "field list", p.len()) }
        let before = p.peek_rest();
        let kind = ms_pdb::types::Leaf(u16::from_le_bytes([before[0], before[1]]));
        match Field::parse(&mut p) {
            Ok(_) => counts.add("field", format!("{:04x} {kind:?}", kind.0), before.len() - p.len()),
            Err(_) => return counts.add("stopped early", format!("field list at {:04x}", kind.0), before.len()),
        }
    }
}

fn types(counts: &mut Counts, group: &'static str, stream: &TypeStream<Vec<u8>>) {
    let mut iter = stream.iter_type_records();
    for record in iter.by_ref() {
        let kind = format!("{:04x} {:?}", record.kind.0, record.kind);
        counts.add(group, &kind, record.data.len() + 4);
        let mut p = Parser::new(record.data);
        match TypeData::parse(record.kind, &mut p) {
            Ok(TypeData::Unknown) => counts.add("not decoded: type", kind, record.data.len()),
            Ok(TypeData::FieldList(list)) => fields(counts, list.bytes),
            Ok(_) if meaningful(p.peek_rest()) => counts.add("bytes left over: type", kind, p.peek_rest().len()),
            Ok(_) => {}
            Err(_) => counts.add("failed: type", kind, record.data.len()),
        }
    }
    if !iter.rest().is_empty() { counts.add("stopped early", group, iter.rest().len()) }
}

fn lines(counts: &mut Counts, data: &[u8]) {
    let mut iter = LineData::new(data).subsections();
    for section in iter.by_ref() {
        counts.add("subsection", format!("{:02x} {:?}", section.kind.0, section.kind), section.data.len() + 8);
        if section.kind == SubsectionKind::LINES {
            match LinesSubsection::parse(section.data) {
                Ok(parsed) => for block in parsed.blocks() { for _ in block.lines() { counts.add("line", "entry", 8) } },
                Err(_) => counts.add("failed: lines", "", section.data.len()),
            }
        }
    }
    if !iter.rest().is_empty() { counts.add("stopped early", "subsections", iter.rest().len()) }
}

pub fn report(data: &[u8]) -> Result<Counts> {
    let pdb = Pdb::open_from_random_file(Memory(data))?;
    let mut counts = Counts::default();
    let mut owners: BTreeMap<u32, String> = BTreeMap::new();
    let mut own = |stream: Option<u32>, name: String| { if let Some(stream) = stream { owners.insert(stream, name); } };
    for (stream, name) in [(0, "old directory"), (1, "info"), (2, "types"), (3, "dbi"), (4, "ids")] { own(Some(stream), name.into()) }

    let header = pdb.dbi_header();
    own(header.sym_record_stream().ok(), "symbol records".into());
    own(header.global_stream_index().ok(), "globals index".into());
    own(header.public_stream_index().ok(), "publics index".into());
    for (name, stream) in pdb.named_streams().iter() { own(Some(*stream), format!("named {name}")) }
    for (kind, stream) in pdb.optional_debug_streams()?.iter() { own(Some(stream), format!("debug {}", kind.name().unwrap_or("?"))) }

    for (group, stream) in [("type", pdb.read_type_stream()?), ("id", pdb.read_ipi_stream()?)] {
        own(stream.hash_stream(), format!("{group} hash"));
        types(&mut counts, group, &stream);
    }
    if let Ok(stream) = header.sym_record_stream() {
        symbols(&mut counts, "global symbol", &pdb.read_stream_to_vec(stream)?);
    }
    for module in pdb.modules()?.iter() {
        let Some(index) = module.stream() else { counts.add("module", "without stream", 0); continue };
        own(Some(index), "module".into());
        let stream = pdb.read_stream_to_vec(index)?;
        let (syms, c11, c13) = (module.sym_size() as usize, module.c11_size() as usize, module.c13_size() as usize);
        counts.add("module", "with stream", stream.len());
        if c11 > 0 { counts.add("not decoded: old C11 lines", "", c11) }
        if syms + c11 + c13 > stream.len() { counts.add("failed: module sizes", "", stream.len()); continue }
        if syms > 4 { symbols(&mut counts, "module symbol", &stream[4..syms]) }
        lines(&mut counts, &stream[syms + c11..syms + c11 + c13]);
        // After the lines: a size and the offsets of the global symbols that this module uses.
        let rest = &stream[syms + c11 + c13..];
        let refs = rest.get(..4).map_or(0, |size| 4 + u32::from_le_bytes(size.try_into().unwrap()) as usize);
        if rest.len() > refs { counts.add("stopped early", "after global references", rest.len() - refs) }
    }
    for stream in 0..pdb.num_streams() {
        let size = pdb.stream_len(stream) as usize;
        match owners.get(&stream) {
            Some(name) => counts.add("stream", name, size),
            None if size > 0 => counts.add("stream without owner", stream, size),
            None => {}
        }
    }
    Ok(counts)
}
