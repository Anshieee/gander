//! Counts of what was found, by group and kind.
use std::collections::{BTreeMap, HashMap};

#[derive(Default)]
pub struct Counts {
    named: BTreeMap<(&'static str, String), (u64, u64)>,
    codes: HashMap<(&'static str, u16), (u64, u64, String)>,
}

impl Counts {
    pub fn add(&mut self, group: &'static str, kind: impl ToString, bytes: usize) {
        let entry = self.named.entry((group, kind.to_string())).or_default();
        entry.0 += 1;
        entry.1 += bytes as u64;
    }

    /// The same for the most common records. It makes the name only once.
    pub fn code(&mut self, group: &'static str, code: u16, bytes: usize, name: impl Fn() -> String) {
        let entry = self.codes.entry((group, code)).or_insert_with(|| (0, 0, name()));
        entry.0 += 1;
        entry.1 += bytes as u64;
    }

    pub fn text(&self) -> String {
        let mut all = self.named.clone();
        for ((group, _), (count, bytes, name)) in &self.codes { all.insert((group, name.clone()), (*count, *bytes)); }
        all.iter().map(|((group, kind), (count, bytes))| format!("{group}\t{kind}\t{count}\t{bytes}\n")).collect()
    }
}
