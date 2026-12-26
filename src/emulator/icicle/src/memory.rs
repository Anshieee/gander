//! The memory of the program, for what gander does as if it were code of the program.
use icicle_vm::cpu::{Cpu, mem::{MemError, perm}};

pub const PAGE: u64 = 0x1000;
/// How much is read or written at once. A larger size can be a wrong one, and it stops at the first bad byte.
const PART: u64 = 0x1000;

#[derive(Clone, Copy, PartialEq)]
pub enum Fault {
    Read(u64),
    Write(u64),
    /// `free` or `realloc` got an address that is not of a block, or that is already free.
    Free(u64),
    /// The program uses more memory than the emulator gives.
    TooMuch,
}

type Result<T> = std::result::Result<T, Fault>;

pub fn read(cpu: &mut Cpu, at: u64, size: u64) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    for (start, count) in parts(at, size) {
        let done = bytes.len();
        bytes.resize(done + count as usize, 0);
        cpu.mem.read_bytes(start, &mut bytes[done..], perm::READ).map_err(|error| match error {
            MemError::OutOfMemory => Fault::TooMuch,
            _ => Fault::Read(first_without(cpu, start, count, perm::READ)),
        })?;
    }
    Ok(bytes)
}

pub fn read_byte(cpu: &mut Cpu, at: u64) -> Result<u8> {
    Ok(read(cpu, at, 1)?[0])
}

pub fn read_word(cpu: &mut Cpu, at: u64) -> Result<u64> {
    Ok(u64::from_le_bytes(read(cpu, at, 8)?.try_into().unwrap()))
}

pub fn write(cpu: &mut Cpu, at: u64, bytes: &[u8]) -> Result<()> {
    let mut rest = bytes;
    for (start, count) in parts(at, bytes.len() as u64) {
        let (now, later) = rest.split_at(count as usize);
        write_part(cpu, start, now)?;
        rest = later;
    }
    Ok(())
}

pub fn fill(cpu: &mut Cpu, at: u64, byte: u8, size: u64) -> Result<()> {
    let bytes = [byte; PART as usize];
    parts(at, size).try_for_each(|(start, count)| write_part(cpu, start, &bytes[..count as usize]))
}

/// The text without its zero. `limit`: how many bytes to look at.
pub fn read_text(cpu: &mut Cpu, at: u64, limit: u64) -> Result<Vec<u8>> {
    let mut text = Vec::new();
    for i in 0..limit {
        match read_byte(cpu, at.wrapping_add(i))? {
            0 => break,
            byte => text.push(byte),
        }
    }
    Ok(text)
}

/// The first byte of a range that the program cannot use so.
pub fn first_without(cpu: &Cpu, at: u64, size: u64, needed: u8) -> u64 {
    (0..size).map(|i| at.wrapping_add(i)).find(|at| cpu.mem.get_perm(*at) & needed == 0).unwrap_or(at)
}

/// Changes what the program can do with some bytes. The addresses of the code stay the same, so Icicle does not have to forget it.
pub fn allow(cpu: &mut Cpu, at: u64, size: u64, permissions: u8) {
    if size == 0 {
        return;
    }
    let had_changes = cpu.mem.mapping_changed;
    cpu.mem.update_perm(at, size, permissions).expect("the memory exists");
    cpu.mem.mapping_changed = had_changes;
}

fn write_part(cpu: &mut Cpu, at: u64, bytes: &[u8]) -> Result<()> {
    cpu.mem.write_bytes(at, bytes, perm::WRITE).map_err(|error| match error {
        MemError::OutOfMemory => Fault::TooMuch,
        _ => Fault::Write(first_without(cpu, at, bytes.len() as u64, perm::WRITE)),
    })
}

fn parts(at: u64, size: u64) -> impl Iterator<Item = (u64, u64)> {
    (0..size.div_ceil(PART)).map(move |i| (at.wrapping_add(i * PART), PART.min(size - i * PART)))
}
