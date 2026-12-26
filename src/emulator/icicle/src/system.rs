//! What Linux answers to a program, when that does not need a system: its files are only a terminal.
use std::rc::Rc;

use icicle_vm::cpu::Cpu;

use crate::{memory::{self, Fault}, world::{Rules, World}};

/// The errors that Linux gives, as negative numbers.
const BAD_ADDRESS: i64 = -14;
const NOT_FOR_TERMINALS: i64 = -25;
const CANNOT_SEEK: i64 = -29;

/// The input, the output and the errors are a terminal, so the program writes its text at once.
const LAST_TERMINAL: u64 = 2;
const INPUT: u64 = 0;

const TERMINAL_SETTINGS: u64 = 0x5401;
const TERMINAL_SIZE: u64 = 0x5413;
const ROWS_AND_COLUMNS: [u8; 8] = [24, 0, 80, 0, 0, 0, 0, 0];
/// `struct stat` has the kind of the file, and who can use it, at the byte 24.
const STAT_SIZE: usize = 144;
const KIND: usize = 24;
const TERMINAL_KIND: u32 = 0o020620;
/// Of what the kernel knows about a signal: the handler, the options, where the handler returns to, and the other signals.
const ACTION_SIZE: u64 = 32;
/// Of `struct iovec`: where some bytes are, and how many.
const PART_SIZE: u64 = 16;
const THREAD_ID: i64 = 1;
/// To tell other threads that a lock is free, in the low bits of what `futex` gets.
const FUTEX_KINDS: u64 = 0x7f;
const FUTEX_WAKE: u64 = 1;
/// The clock starts at the first second of 2026, and each instruction takes a nanosecond. So two runs of a program see the same times.
const START_OF_TIME: u64 = 1_767_225_600;
const SECOND: u64 = 1_000_000_000;

/// None: gander does not know the answer.
pub fn answer(rules: &Rules, world: &mut World, cpu: &mut Cpu, number: u64, arguments: [u64; 4]) -> Result<Option<u64>, Fault> {
    if let Some(result) = rules.results.get(&number) {
        return Ok(Some(*result));
    }
    match know(rules, world, cpu, number, arguments) {
        Ok(result) => Ok(result.map(|result| result as u64)),
        Err(Fault::TooMuch) => Err(Fault::TooMuch),
        Err(_) => Ok(Some(BAD_ADDRESS as u64)),
    }
}

fn know(rules: &Rules, world: &mut World, cpu: &mut Cpu, number: u64, [a, b, c, d]: [u64; 4]) -> Result<Option<i64>, Fault> {
    let is_terminal = a <= LAST_TERMINAL;
    let is_output = is_terminal && a != INPUT;
    Ok(match number {
        0 if a == INPUT => read(rules, world, cpu, &[(b, c)])?, // read
        19 if a == INPUT => {
            let parts = parts_at(cpu, b, c)?;
            read(rules, world, cpu, &parts)? // readv
        }
        1 if is_output => Some(write(world, cpu, &[(b, c)])?), // write
        20 if is_output => {
            let parts = parts_at(cpu, b, c)?;
            Some(write(world, cpu, &parts)?) // writev
        }
        3 => is_terminal.then_some(0), // close
        5 if is_terminal => Some(describe_terminal(cpu, b)?), // fstat
        262 if is_terminal && memory::read_byte(cpu, b)? == 0 => Some(describe_terminal(cpu, c)?), // newfstatat, without a path
        8 => is_terminal.then_some(CANNOT_SEEK), // lseek
        16 if is_terminal => match b {
            TERMINAL_SETTINGS => Some(0),
            TERMINAL_SIZE => {
                memory::write(cpu, c, &ROWS_AND_COLUMNS)?;
                Some(0)
            }
            _ => Some(NOT_FOR_TERMINALS),
        }, // ioctl
        72 if is_terminal => match b {
            1 | 2 | 4 => Some(0), // F_GETFD, F_SETFD and F_SETFL
            3 => Some(2),         // F_GETFL. The terminal is open to read and to write
            _ => None,
        }, // fcntl
        // No signal comes, so what the program does with them does not matter.
        37 => Some(0), // alarm
        13 => {
            if c != 0 {
                memory::fill(cpu, c, 0, ACTION_SIZE)?;
            }
            Some(0) // rt_sigaction
        }
        14 => {
            if c != 0 {
                memory::fill(cpu, c, 0, d.min(ACTION_SIZE))?;
            }
            Some(0) // rt_sigprocmask
        }
        228 => {
            let steps = cpu.icount();
            memory::write(cpu, b, &(START_OF_TIME + steps / SECOND).to_le_bytes())?;
            memory::write(cpu, b + 8, &(steps % SECOND).to_le_bytes())?;
            Some(0) // clock_gettime
        }
        186 => Some(THREAD_ID),                             // gettid
        202 if b & FUTEX_KINDS == FUTEX_WAKE => Some(0),    // futex. No other thread waits
        _ => None,
    })
}

fn read(rules: &Rules, world: &mut World, cpu: &mut Cpu, parts: &[(u64, u64)]) -> Result<Option<i64>, Fault> {
    let Some(input) = &rules.input else { return Ok(None) };
    let before = world.taken;
    for (to, size) in parts {
        let left = &input[world.taken..];
        let bytes = &left[..left.len().min(*size as usize)];
        memory::write(cpu, *to, bytes)?;
        world.taken += bytes.len();
    }
    Ok(Some((world.taken - before) as i64))
}

fn write(world: &mut World, cpu: &mut Cpu, parts: &[(u64, u64)]) -> Result<i64, Fault> {
    let mut written = 0;
    for (from, size) in parts {
        let bytes = memory::read(cpu, *from, *size)?;
        written += bytes.len() as i64;
        Rc::make_mut(&mut world.output).extend(bytes);
    }
    Ok(written)
}

fn parts_at(cpu: &mut Cpu, at: u64, count: u64) -> Result<Vec<(u64, u64)>, Fault> {
    (0..count).map(|i| Ok((memory::read_word(cpu, at + i * PART_SIZE)?, memory::read_word(cpu, at + i * PART_SIZE + 8)?))).collect()
}

fn describe_terminal(cpu: &mut Cpu, to: u64) -> Result<i64, Fault> {
    let mut about = [0; STAT_SIZE];
    about[KIND..KIND + 4].copy_from_slice(&TERMINAL_KIND.to_le_bytes());
    memory::write(cpu, to, &about)?;
    Ok(0)
}
