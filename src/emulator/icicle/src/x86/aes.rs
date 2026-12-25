//! One round of AES, which is what each instruction does.

const fn times_two(byte: u8) -> u8 {
    byte << 1 ^ if byte & 0x80 != 0 { 0x1b } else { 0 }
}

const fn times(mut byte: u8, mut by: u8) -> u8 {
    let mut result = 0;
    while by != 0 {
        if by & 1 != 0 {
            result ^= byte;
        }
        byte = times_two(byte);
        by >>= 1;
    }
    result
}

/// The byte that each one changes to: its inverse, with the bits mixed.
const SUBSTITUTES: [u8; 256] = {
    let mut table = [0x63; 256];
    let (mut number, mut inverse) = (1_u8, 1_u8);
    loop {
        number = times(number, 3);
        inverse = times(inverse, 0xf6); // 0xf6 is the inverse of 3
        table[number as usize] = inverse ^ inverse.rotate_left(1) ^ inverse.rotate_left(2) ^ inverse.rotate_left(3) ^ inverse.rotate_left(4) ^ 0x63;
        if number == 1 {
            break table;
        }
    }
};

const ORIGINALS: [u8; 256] = {
    let mut table = [0; 256];
    let mut i = 0;
    while i < 256 {
        table[SUBSTITUTES[i] as usize] = i as u8;
        i += 1;
    }
    table
};

fn mix(state: &[u8; 16], by: [u8; 4]) -> [u8; 16] {
    std::array::from_fn(|i| (0..4).fold(0, |sum, k| sum ^ times(state[i / 4 * 4 + k], by[(k + 4 - i % 4) % 4])))
}

fn finish(state: [u8; 16], key: &[u8], to: &mut [u8]) {
    for ((to, byte), key) in to.iter_mut().zip(state).zip(key) {
        *to = byte ^ key;
    }
}

const FORWARD: [u8; 4] = [2, 3, 1, 1];
const BACK: [u8; 4] = [14, 11, 13, 9];
fn substitute(state: &[u8]) -> [u8; 16] {
    std::array::from_fn(|i| SUBSTITUTES[usize::from(state[(i + i % 4 * 4) % 16])])
}
fn restore(state: &[u8]) -> [u8; 16] {
    std::array::from_fn(|i| ORIGINALS[usize::from(state[(i + 16 - i % 4 * 4) % 16])])
}

pub fn encrypt(state: &[u8], key: &[u8], _: u8, to: &mut [u8]) {
    finish(mix(&substitute(state), FORWARD), key, to);
}
pub fn encrypt_last(state: &[u8], key: &[u8], _: u8, to: &mut [u8]) {
    finish(substitute(state), key, to);
}
pub fn decrypt(state: &[u8], key: &[u8], _: u8, to: &mut [u8]) {
    finish(mix(&restore(state), BACK), key, to);
}
pub fn decrypt_last(state: &[u8], key: &[u8], _: u8, to: &mut [u8]) {
    finish(restore(state), key, to);
}
/// Makes a key for `decrypt` from one for `encrypt`.
pub fn invert_key(key: &[u8], _: &[u8], _: u8, to: &mut [u8]) {
    finish(mix(key.try_into().unwrap(), BACK), &[0; 16], to);
}
pub fn next_key(key: &[u8], _: &[u8], number: u8, to: &mut [u8]) {
    for (part, to) in [4, 12].into_iter().zip(to.chunks_exact_mut(8)) {
        let word: [u8; 4] = std::array::from_fn(|i| SUBSTITUTES[usize::from(key[part + i])]);
        to[..4].copy_from_slice(&word);
        to[4..].copy_from_slice(&[word[1] ^ number, word[2], word[3], word[0]]);
    }
}
