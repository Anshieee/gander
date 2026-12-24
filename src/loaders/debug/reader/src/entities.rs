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

/// The entities of all units, by their place in .debug_info. One can point to another in any unit.
#[derive(Default)]
pub struct Entities<'a> {
    by_place: HashMap<usize, Entity<'a>>,
    by_signature: HashMap<u64, usize>,
}

impl<'a> Entities<'a> {
    pub fn add(&mut self, at: usize, entity: Entity<'a>) { self.by_place.insert(at, entity); }

    pub fn add_signature(&mut self, signature: u64, at: usize) { self.by_signature.insert(signature, at); }

    pub fn has_signature(&self, signature: u64) -> bool { self.by_signature.contains_key(&signature) }

    pub fn place_of(&self, link: Link) -> Option<usize> {
        match link {
            Link::Place(at) => Some(at),
            Link::Signature(signature) => self.by_signature.get(&signature).copied(),
        }
    }

    /// The entity, and then the ones that it completes.
    pub fn chain(&self, at: usize) -> impl Iterator<Item = &Entity<'a>> {
        let next = |entity: &&Entity<'a>| entity.declaration.and_then(|link| self.by_place.get(&self.place_of(link)?));
        std::iter::successors(self.by_place.get(&at), next).take(MAX_CHAIN)
    }

    /// The entry that this one completes.
    pub fn origin_of(&self, at: usize) -> Option<usize> { self.place_of(self.by_place.get(&at)?.declaration?) }

    pub fn type_of(&self, at: usize) -> Option<usize> {
        let at = self.chain(at).find_map(|entity| entity.kind).and_then(|link| self.place_of(link))?;
        Some(self.whole(at).unwrap_or(at))
    }

    /// The type that an entry only announces, when it is in one of the files.
    pub fn whole(&self, at: usize) -> Option<usize> { self.place_of(self.by_place.get(&at)?.whole?) }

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
        if let Some(parent) = entity.parent { self.write_name(parent, depth - 1, name) }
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
