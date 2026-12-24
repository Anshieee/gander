//! The packets of the GDB Remote Serial Protocol: `$text#checksum`.
use std::{
    io::{BufReader, Read, Write},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{Receiver, channel},
    },
};

/// What a client sends to stop a program that runs.
const INTERRUPT: u8 = 3;

pub struct Input {
    pub packets: Receiver<Vec<u8>>,
}

impl Input {
    /// Reads in another thread, because the client can interrupt while the program runs.
    pub fn start(interrupt: Arc<AtomicBool>) -> Self {
        let (sender, packets) = channel();
        std::thread::spawn(move || {
            let mut input = BufReader::new(std::io::stdin()).bytes().map_while(Result::ok);
            loop {
                // The client is gone. The program can be in a loop that never ends, so nothing waits for it.
                let Some(byte) = input.next() else { std::process::exit(0) };
                if byte == INTERRUPT {
                    interrupt.store(true, Ordering::Relaxed);
                } else if byte == b'$' {
                    let Some(packet) = read_packet(&mut input) else { std::process::exit(0) };
                    // An interrupt is for what runs when it arrives, and never for what comes after.
                    interrupt.store(false, Ordering::Relaxed);
                    if sender.send(packet).is_err() {
                        return;
                    }
                }
            }
        });
        Self { packets }
    }
}

/// None: the input ended. The checksum is not checked, because a pipe does not change the bytes.
fn read_packet(input: &mut impl Iterator<Item = u8>) -> Option<Vec<u8>> {
    let mut packet = Vec::new();
    loop {
        match input.next()? {
            b'#' => break,
            b'}' => packet.push(input.next()? ^ 0x20),
            byte => packet.push(byte),
        }
    }
    input.next()?;
    input.next()?;
    Some(packet)
}

/// The answers have only letters, digits and signs that need no escape.
pub fn write(output: &mut impl Write, packet: &[u8]) -> std::io::Result<()> {
    let checksum = packet.iter().fold(0u8, |sum, byte| sum.wrapping_add(*byte));
    output.write_all(b"$")?;
    output.write_all(packet)?;
    write!(output, "#{checksum:02x}")?;
    output.flush()
}
