//! Keeps one copy of equal types, because each unit repeats the types of the headers that it includes.
//! Two are equal only when all that they say is equal, and also the types that they use.
use crate::output::{Child, NONE, Output, Type};
use std::collections::HashMap;

/// The type has no number in the result yet.
const UNSET: u32 = NONE - 1;

/// V8 needs 40. A damaged file could ask for millions, and then the copies stay.
const MAX_ROUNDS: usize = 64;

#[derive(Default)]
pub struct Shared {
    /// A type in the result, by the hash of what it says and of the numbers that it uses.
    by_hash: HashMap<u64, u32>,
    /// The same for the types that use themselves through others, such as a node of a list. They have no numbers to start from.
    in_circles: HashMap<u64, u32>,
    /// Where the first copy of each type in the result was.
    first_seen: Vec<u64>,
    seen: u64,
}

/// The types that wait for a number. What they use is a position in this list.
#[derive(Clone, Copy)]
struct Waiting<'t> { types: &'t [Type], children: &'t [Child] }

impl<'t> Waiting<'t> {
    fn children_of(&self, position: u32) -> &'t [Child] { children_of(&self.types[position as usize], self.children) }

    /// The positions that a type uses, or NONE.
    fn uses(self, position: u32) -> impl Iterator<Item = u32> + 't {
        std::iter::once(self.types[position as usize].of).chain(self.children_of(position).iter().map(|child| child.of))
    }

    fn hash(&self, position: u32, number: impl Fn(u32) -> u32) -> u64 {
        let own = &self.types[position as usize];
        let words = [pair(own.kind, own.name), own.size, pair(own.extra, own.children), pair(own.file, own.line), number(own.of).into()];
        self.children_of(position).iter().fold(words.into_iter().fold(0, mix), |hash, child| {
            [pair(child.kind, child.name), child.value as u64, pair(child.bit_offset, child.bit_size), number(child.of).into()].into_iter().fold(hash, mix)
        })
    }

    fn is_same(&self, position: u32, other: u32, output: &Output, number: impl Fn(u32) -> u32) -> bool {
        let with = |own: &Type| Type { of: number(own.of), first_child: 0, ..*own };
        let other = &output.types[other as usize];
        with(&self.types[position as usize]) == Type { first_child: 0, ..*other }
            && self.children_of(position).iter().zip(children_of(other, &output.children)).all(|(own, other)| Child { of: number(own.of), ..*own } == *other)
    }

    fn write(&self, position: u32, output: &mut Output, number: impl Fn(u32) -> u32) {
        let own = &self.types[position as usize];
        output.types.push(Type { of: number(own.of), first_child: output.children.len() as u32, ..*own });
        output.children.extend(self.children_of(position).iter().map(|child| Child { of: number(child.of), ..*child }));
    }
}

fn children_of<'t>(own: &Type, children: &'t [Child]) -> &'t [Child] { &children[own.first_child as usize..][..own.children as usize] }

fn pair(low: u32, high: u32) -> u64 { u64::from(low) | u64::from(high) << 32 }

/// The order matters: otherwise, two types that point to each other would have the same hash.
fn mix(hash: u64, word: u64) -> u64 {
    let mixed = (hash.rotate_left(5) ^ word).wrapping_add(1).wrapping_mul(0x9e37_79b9_7f4a_7c15);
    mixed ^ (mixed >> 29)
}

fn number_in(numbers: &[u32], position: u32) -> u32 { if position == NONE { NONE } else { numbers[position as usize] } }

impl Shared {
    /// Adds to the result the types that it does not have. Gives the number of each one.
    pub fn add(&mut self, types: &[Type], children: &[Child], output: &mut Output) -> Vec<u32> {
        let waiting = Waiting { types, children };
        let mut numbers = vec![UNSET; types.len()];
        // The algorithm of Tarjan: it finds the circles, and each one comes after the types that it uses.
        let (mut order, mut lowest) = (vec![0u32; types.len()], vec![0u32; types.len()]);
        let (mut visited, mut path, mut open) = (0, Vec::new(), Vec::new());
        for root in 0..types.len() as u32 {
            if order[root as usize] != 0 { continue }
            let mut enter = Some(root);
            loop {
                if let Some(position) = enter.take() {
                    visited += 1;
                    order[position as usize] = visited;
                    lowest[position as usize] = visited;
                    path.push(position);
                    open.push((position, waiting.uses(position)));
                }
                let Some((position, uses)) = open.last_mut() else { break };
                let position = *position as usize;
                if let Some(used) = uses.next() {
                    if used == NONE || numbers[used as usize] != UNSET { continue }
                    if order[used as usize] == 0 { enter = Some(used) } else { lowest[position] = lowest[position].min(order[used as usize]) }
                    continue;
                }
                open.pop();
                if let Some(&(user, _)) = open.last() { lowest[user as usize] = lowest[user as usize].min(lowest[position]) }
                if lowest[position] != order[position] { continue }
                let start = path.iter().rposition(|&other| other as usize == position).unwrap();
                let mut circle = path.split_off(start);
                circle.sort_unstable();
                if let [only] = circle[..] && waiting.uses(only).all(|used| used != only) {
                    numbers[position] = self.add_one(waiting, only, &numbers, output);
                } else {
                    self.add_circle(waiting, &circle, &mut numbers, output);
                }
            }
        }
        self.first_seen.resize(output.types.len(), u64::MAX);
        for (at, &number) in (self.seen..).zip(&numbers) { self.first_seen[number as usize] = self.first_seen[number as usize].min(at) }
        self.seen += types.len() as u64;
        numbers
    }

    /// All that it uses has a number.
    fn add_one(&mut self, waiting: Waiting, position: u32, numbers: &[u32], output: &mut Output) -> u32 {
        let number = |used| number_in(numbers, used);
        let new = output.types.len() as u32;
        let known = *self.by_hash.entry(waiting.hash(position, number)).or_insert(new);
        if known != new && waiting.is_same(position, known, output, number) { return known }
        waiting.write(position, output, number);
        new
    }

    fn add_circle(&mut self, waiting: Waiting, circle: &[u32], numbers: &mut [u32], output: &mut Output) {
        let hashes = hashes_of(waiting, circle, numbers);
        // The hashes only propose a number for each type. Then all are compared, with the proposed numbers in what they use.
        let proposed_number = |proposed: &[u32], used| match number_in(numbers, used) {
            UNSET => proposed[circle.binary_search(&used).unwrap()],
            number => number,
        };
        let fits = |proposed: &[u32], output: &Output| {
            circle.iter().zip(proposed).all(|(&position, &number)| waiting.is_same(position, number, output, |used| proposed_number(proposed, used)))
        };
        let known: Option<Vec<u32>> = hashes.iter().map(|hash| self.in_circles.get(hash).copied()).collect();
        let proposed = known.filter(|known| fits(known, output)).unwrap_or_else(|| {
            let (first, first_child) = (output.types.len(), output.children.len());
            let mut new = HashMap::new();
            let mut different = Vec::new();
            let proposed: Vec<u32> = circle.iter().zip(&hashes).map(|(&position, &hash)| {
                *new.entry(hash).or_insert_with(|| { different.push(position); (first + different.len() - 1) as u32 })
            }).collect();
            for &position in &different { waiting.write(position, output, |used| proposed_number(&proposed, used)) }
            if fits(&proposed, output) {
                self.in_circles.extend(new);
                return proposed;
            }
            output.types.truncate(first);
            output.children.truncate(first_child);
            let proposed: Vec<u32> = (first as u32..).take(circle.len()).collect();
            for &position in circle { waiting.write(position, output, |used| proposed_number(&proposed, used)) }
            proposed
        });
        for (&position, &number) in circle.iter().zip(&proposed) { numbers[position as usize] = number }
        // The unit can have another copy of one of them that nothing in the circle uses.
        for (&position, &number) in circle.iter().zip(&proposed) {
            self.by_hash.entry(waiting.hash(position, |used| number_in(numbers, used))).or_insert(number);
        }
    }

    /// Puts the types in the order of their first copies in the file.
    pub fn finish(self, output: &mut Output) {
        let mut sorted: Vec<u32> = (0..output.types.len() as u32).collect();
        sorted.sort_unstable_by_key(|&number| self.first_seen[number as usize]);
        let mut places = vec![0; sorted.len()];
        for (place, &number) in sorted.iter().enumerate() { places[number as usize] = place as u32 }
        output.types = sorted.iter().map(|&number| output.types[number as usize]).collect();
        let used = output.types.iter_mut().map(|own| &mut own.of).chain(output.children.iter_mut().map(|child| &mut child.of));
        let used = used.chain(output.functions.iter_mut().map(|function| &mut function.returns)).chain(output.variables.iter_mut().map(|variable| &mut variable.of));
        for number in used { if *number != NONE { *number = places[*number as usize] } }
    }
}

/// A hash for each type of a circle. It looks one step farther in each round, until no more types become different.
fn hashes_of(waiting: Waiting, circle: &[u32], numbers: &[u32]) -> Vec<u64> {
    let mut hashes: Vec<u64> = circle.iter().map(|&position| waiting.hash(position, |used| number_in(numbers, used))).collect();
    let mut inside = Vec::new();
    let mut ends = Vec::new();
    for &position in circle {
        inside.extend(waiting.uses(position).filter(|&used| number_in(numbers, used) == UNSET).map(|used| circle.binary_search(&used).unwrap()));
        ends.push(inside.len());
    }
    let mut different = without_copies(&hashes);
    for _ in 0..MAX_ROUNDS {
        let mut start = 0;
        hashes = ends.iter().zip(&hashes).map(|(&end, &hash)| inside[std::mem::replace(&mut start, end)..end].iter().fold(hash, |hash, &used| mix(hash, hashes[used]))).collect();
        let now = without_copies(&hashes);
        let is_done = now.len() == different.len();
        different = now;
        if is_done { break }
    }
    // A pointer can look the same in two circles that are different farther away, so each hash also has the whole circle.
    let whole = different.into_iter().fold(0, mix);
    hashes.into_iter().map(|hash| mix(whole, hash)).collect()
}

fn without_copies(hashes: &[u64]) -> Vec<u64> {
    let mut hashes = hashes.to_vec();
    hashes.sort_unstable();
    hashes.dedup();
    hashes
}
