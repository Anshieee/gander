//! An emulator that a client controls with the GDB Remote Serial Protocol, on stdin and stdout.
//! It starts with no memory. The packets that GDB does not have start with `QGander`.
mod history;
mod machine;
mod packet;
mod registers;
mod stop;
mod x86;

use std::{io::Write, path::PathBuf};

use machine::{Machine, Permissions};
use packet::Input;
use stop::Stop;

const OK: &str = "OK";
/// The client asked for something that is not possible, such as memory that does not exist.
const ERROR: &str = "E01";

fn main() {
    let processors = PathBuf::from(std::env::args_os().nth(1).expect("the folder with the descriptions of the processors"));
    let mut machine = Machine::new(&processors);
    let input = Input::start(machine.interrupt());
    let mut output = std::io::stdout();
    let mut needs_ack = true;
    for packet in input.packets {
        if needs_ack {
            output.write_all(b"+").unwrap();
        }
        needs_ack &= packet != b"QStartNoAckMode";
        if packet == b"k" {
            return;
        }
        let answer = answer(&mut machine, &packet).unwrap_or_else(|| ERROR.into());
        if packet::write(&mut output, answer.as_bytes()).is_err() {
            return; // the client is gone
        }
    }
}

/// None: the packet is wrong, or what it asks for is not possible.
fn answer(machine: &mut Machine, packet: &[u8]) -> Option<String> {
    if let Some(rest) = packet.strip_prefix(b"X") {
        let split = rest.iter().position(|byte| *byte == b':')?;
        let (at, size) = two_numbers(std::str::from_utf8(&rest[..split]).ok()?)?;
        let bytes = &rest[split + 1..];
        return (bytes.len() as u64 == size && machine.write(at, bytes)).then(|| OK.into());
    }
    let text = std::str::from_utf8(packet).ok()?;
    if let Some(range) = text.strip_prefix("QGander.map:") {
        let (range, permissions) = range.rsplit_once(',')?;
        let (at, size) = two_numbers(range)?;
        let has = |letter| permissions.contains(letter);
        return machine.map(at, size, Permissions { read: has('r'), write: has('w'), execute: has('x') }).then(|| OK.into());
    }
    if let Some(range) = text.strip_prefix("QGander.unmap:") {
        let (at, size) = two_numbers(range)?;
        return machine.unmap(at, size).then(|| OK.into());
    }
    if let Some(steps) = text.strip_prefix("QGander.back:") {
        return Some(stop_text(machine.back_to(u64::from_str_radix(steps, 16).ok()?)));
    }
    if let Some(range) = text.strip_prefix("qXfer:features:read:target.xml:") {
        let (at, size) = two_numbers(range)?;
        return Some(part_of(&registers::describe(), at as usize, size as usize));
    }
    match text {
        "QStartNoAckMode" => return Some(OK.into()),
        "?" => return Some(stop_text(&machine.last_stop)),
        "g" => return Some(machine.registers().iter().map(|bytes| to_hex(bytes)).collect()),
        "c" => return Some(stop_text(machine.run())),
        "s" => return Some(stop_text(machine.step())),
        "bs" => return Some(stop_text(machine.step_back())),
        _ => {}
    }
    if text.starts_with("qSupported") {
        return Some("PacketSize=1000000;QStartNoAckMode+;qXfer:features:read+;ReverseStep+".into());
    }
    let rest = text.get(1..)?;
    match text.as_bytes()[0] {
        b'm' => two_numbers(rest).and_then(|(at, size)| machine.read(at, size)).map(|bytes| to_hex(&bytes)),
        b'P' => {
            let (number, value) = rest.split_once('=')?;
            machine.set_register(usize::from_str_radix(number, 16).ok()?, &from_hex(value)?).then(|| OK.into())
        }
        kind @ (b'Z' | b'z') => {
            // Only the type 0, a breakpoint in the code.
            let (at, _) = two_numbers(rest.strip_prefix("0,")?)?;
            machine.set_breakpoint(at, kind == b'Z');
            Some(OK.into())
        }
        _ => Some(String::new()), // not supported
    }
}

/// What stopped the program is in fields of our own, which other clients ignore.
fn stop_text(stop: &Stop) -> String {
    let mut text = format!("T{:02x}gander.reason:{};gander.steps:{:x};", stop.signal, stop.reason, stop.steps);
    if let Some(address) = stop.address {
        text += &format!("gander.address:{address:x};");
    }
    text
}

fn part_of(text: &str, at: usize, size: usize) -> String {
    let rest = text.get(at..).unwrap_or("");
    if rest.len() <= size { format!("l{rest}") } else { format!("m{}", &rest[..size]) }
}

/// Two hexadecimal numbers, as in `401000,20`.
fn two_numbers(text: &str) -> Option<(u64, u64)> {
    let (first, second) = text.split_once(',')?;
    Some((u64::from_str_radix(first, 16).ok()?, u64::from_str_radix(second, 16).ok()?))
}

fn to_hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    bytes.iter().flat_map(|byte| [DIGITS[(byte >> 4) as usize] as char, DIGITS[(byte & 15) as usize] as char]).collect()
}

fn from_hex(text: &str) -> Option<Vec<u8>> {
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(text.get(i..i + 2)?, 16).ok()).collect()
}
