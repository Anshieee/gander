use crate::attributes::Link;
use crate::output::{NONE, Output};
use gimli::DwTag;
use std::collections::HashMap;

/// Longer chains only happen in damaged files, which can also have circles.
const MAX_CHAIN: usize = 64;

/// A function, a type, a variable, or something that is part of their names.
pub struct Entity<'a> {
    pub tag: DwTag,
    pub name: Option<&'a [u8]>,
    pub parent: Option<usize>,
    /// The entry that describes the same thing, when this one only adds the code or the place.
    pub declaration: Option<Link>,
    /// The type in a unit of its own, when this entry only announces it.
    pub whole: Option<Link>,
    pub kind: Option<Link>, // its type
    pub file: u32,
    pub line: u32,
}

/// An entity in half the memory, because a large program has tens of millions.
struct Kept<'a> {
    at: u32,
    /// `NONE`: it is in nothing that is part of names.
    parent: u32,
    name: Option<&'a [u8]>,
    declaration: Option<KeptLink>,
    kind: Option<KeptLink>,
    file: u32,
    line: u32,
    tag: DwTag,
}

#[derive(Clone, Copy)]
enum KeptLink {
    Place(u32),
    /// Its number in `signatures`.
    Signature(u32),
}

/// The entities of all units, by their place in .debug_info. One can point to another in any unit.
#[derive(Default)]
pub struct Entities<'a> {
    /// The ones of each unit, in order of place. One list for all would need its memory twice each time that it grows.
    units: Vec<Vec<Kept<'a>>>,
    signatures: Vec<u64>,
    by_signature: HashMap<u64, usize>,
    /// Only few files have types in units of their own.
    wholes: HashMap<usize, Link>,
}

impl<'a> Entities<'a> {
    pub fn start_unit(&mut self) {
        if let Some(last) = self.units.last_mut() { last.shrink_to_fit() }
        self.units.push(Vec::new());
    }

    /// Adds one to the unit that started last. They come in order of place.
    pub fn add(&mut self, at: usize, Entity { tag, name, parent, declaration, whole, kind, file, line }: Entity<'a>) {
        if let Some(whole) = whole { self.wholes.insert(at, whole); }
        let [declaration, kind] = [declaration, kind].map(|link| link.map(|link| match link {
            Link::Place(at) => KeptLink::Place(at as u32),
            Link::Signature(signature) => { self.signatures.push(signature); KeptLink::Signature(self.signatures.len() as u32 - 1) }
        }));
        let kept = Kept { at: at as u32, parent: parent.map_or(NONE, |at| at as u32), name, declaration, kind, file, line, tag };
        if let Some(unit) = self.units.last_mut() { unit.push(kept) }
    }

    /// The places of the units are in order only after this, because the ones of several files come together.
    pub fn sort(&mut self) {
        self.units.retain(|unit| !unit.is_empty());
        self.units.sort_by_key(|unit| unit[0].at);
    }

    fn get(&self, at: usize) -> Option<&Kept<'a>> {
        let at = at as u32;
        let unit = self.units.get(self.units.partition_point(|unit| unit[0].at <= at).checked_sub(1)?)?;
        unit.binary_search_by_key(&at, |kept| kept.at).ok().map(|index| &unit[index])
    }

    pub fn add_signature(&mut self, signature: u64, at: usize) { self.by_signature.insert(signature, at); }

    pub fn has_signature(&self, signature: u64) -> bool { self.by_signature.contains_key(&signature) }

    fn place_of(&self, link: Link) -> Option<usize> {
        match link {
            Link::Place(at) => Some(at),
            Link::Signature(signature) => self.by_signature.get(&signature).copied(),
        }
    }

    fn follow(&self, link: KeptLink) -> Option<usize> {
        match link {
            KeptLink::Place(at) => Some(at as usize),
            KeptLink::Signature(index) => self.by_signature.get(&self.signatures[index as usize]).copied(),
        }
    }

    /// The entity, and then the ones that it completes.
    fn chain(&self, at: usize) -> impl Iterator<Item = &Kept<'a>> {
        let next = |entity: &&Kept<'a>| entity.declaration.and_then(|link| self.get(self.follow(link)?));
        std::iter::successors(self.get(at), next).take(MAX_CHAIN)
    }

    /// The entry that this one completes.
    pub fn origin_of(&self, at: usize) -> Option<usize> { self.follow(self.get(at)?.declaration?) }

    pub fn type_of(&self, at: usize) -> Option<usize> {
        let at = self.chain(at).find_map(|entity| entity.kind).and_then(|link| self.follow(link))?;
        Some(self.whole(at).unwrap_or(at))
    }

    /// The type that an entry only announces, when it is in one of the files.
    pub fn whole(&self, at: usize) -> Option<usize> { self.place_of(*self.wholes.get(&at)?) }

    /// The name without what is around it.
    pub fn own_name(&self, at: usize, output: &mut Output) -> u32 {
        self.chain(at).find_map(|entity| entity.name).map_or(NONE, |name| output.string(name))
    }

    /// A name such as `std::vector<int>::size`.
    pub fn full_name(&self, at: usize, output: &mut Output) -> u32 {
        if self.chain(at).all(|entity| entity.name.is_none()) { return NONE }
        let mut name = Vec::new();
        self.write_name(at, MAX_CHAIN, &mut name);
        output.string(&name)
    }

    fn write_name(&self, at: usize, depth: usize, name: &mut Vec<u8>) {
        // The declaration is inside the class, and the code can be outside.
        let Some(entity) = self.chain(self.whole(at).unwrap_or(at)).last().filter(|_| depth > 0) else { return };
        if entity.parent != NONE { self.write_name(entity.parent as usize, depth - 1, name) }
        let nameless = (entity.tag == gimli::DW_TAG_namespace).then_some(&b"(anonymous namespace)"[..]);
        let Some(own) = entity.name.or(nameless) else { return };
        if !name.is_empty() { name.extend(b"::") }
        name.extend(own);
    }

    /// Where the code is, before where it is announced. An entry with only a line is in the file of its declaration.
    pub fn declared_at(&self, at: usize) -> (u32, u32) {
        let line = self.chain(at).position(|entity| entity.line != 0);
        let place = line.and_then(|skip| {
            let line = self.chain(at).nth(skip)?.line;
            Some((self.chain(at).skip(skip).find(|entity| entity.file != NONE)?.file, line))
        });
        place.unwrap_or((NONE, 0))
    }
}
