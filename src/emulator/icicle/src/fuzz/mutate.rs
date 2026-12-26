//! Makes a new input from another one, at random.
use super::random::Random;

const LONGEST_PART: usize = 32;
const LONGEST_COPY: usize = 64;
const BYTES: [u8; 10] = [0, 1, 0x7f, 0x80, 0xff, b' ', b'0', b'"', b'-', b'\n'];
const NUMBERS: [u32; 8] = [0, 1, u32::MAX, i32::MAX as u32, 1 << 31, 1 << 16, 1 << 8, u16::MAX as u32];

/// What a change can use.
pub struct Material<'a> {
    pub corpus: &'a [super::Entry],
    pub words: &'a [Vec<u8>],
    pub longest: usize,
}

/// `focus`: the bytes of `from` that change what the program does.
pub fn mutate(random: &mut Random, from: &[u8], focus: &[usize], Material { corpus, words, longest }: &Material) -> Vec<u8> {
    let mut input = from.to_vec();
    for _ in 0..1usize << random.below(5) {
        let size = input.len();
        if size == 0 {
            input.push(random.next() as u8);
            continue;
        }
        let at = choose_place(random, focus, size);
        match random.below(10) {
            0 => input[at] ^= 1 << random.below(8),
            1 => input[at] = random.next() as u8,
            2 => input[at] = *random.choose(&BYTES),
            3 => input[at] = input[at].wrapping_add(random.below(35) as u8).wrapping_sub(17),
            4 => drop(input.drain(at..at + 1 + random.below((size - at).min(LONGEST_PART)))),
            5 => {
                let part = input[at..at + 1 + random.below((size - at).min(LONGEST_PART))].to_vec();
                let to = random.below(size + 1);
                input.splice(to..to, part);
            }
            6 => input.truncate(1 + random.below(size)),
            7 if !words.is_empty() => {
                let word = random.choose(words).clone();
                let replaced = if random.one_in(2) { 0 } else { word.len().min(size - at) };
                input.splice(at..at + replaced, word);
            }
            8 => {
                let bytes = random.choose(&NUMBERS).to_le_bytes();
                let count = (*random.choose(&[1, 2, 4])).min(size - at);
                let mut bytes = bytes[..count].to_vec();
                if random.one_in(2) {
                    bytes.reverse();
                }
                input[at..at + count].copy_from_slice(&bytes);
            }
            _ => {
                let other = &random.choose(corpus).input;
                if !other.is_empty() {
                    let start = random.below(other.len());
                    let end = start + 1 + random.below((other.len() - start).min(LONGEST_COPY));
                    let to = random.below(size + 1);
                    input.splice(to..to, other[start..end].iter().copied());
                }
            }
        }
    }
    input.truncate(*longest);
    input
}

fn choose_place(random: &mut Random, focus: &[usize], size: usize) -> usize {
    if !focus.is_empty() && !random.one_in(8) {
        let at = *random.choose(focus);
        if at < size {
            return at; // the input can be shorter now
        }
    }
    random.below(size)
}

/// A digit for a digit and a letter for a letter, so a text often keeps its meaning.
pub fn another_like(random: &mut Random, byte: u8) -> u8 {
    let group = match byte {
        b'0'..=b'9' => b'0'..=b'9',
        b'a'..=b'f' => b'a'..=b'f',
        b'g'..=b'z' => b'g'..=b'z',
        b'A'..=b'F' => b'A'..=b'F',
        b'G'..=b'Z' => b'G'..=b'Z',
        1..=31 => 1..=31,
        128..=255 => 128..=255,
        _ => return byte ^ (1 + random.below(31) as u8),
    };
    let size = usize::from(group.end() - group.start()) + 1;
    group.start() + ((usize::from(byte - group.start()) + 1 + random.below(size - 1)) % size) as u8
}
