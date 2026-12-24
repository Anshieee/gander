//! Why a program does not run now.
use icicle_vm::{VmExit, cpu::ExceptionCode as Code};

const INTERRUPT: u8 = 2;
const ILLEGAL: u8 = 4;
const TRAP: u8 = 5;
const ARITHMETIC: u8 = 8;
const ACCESS: u8 = 11;
const SYSTEM_CALL: u8 = 31;

pub struct Stop {
    /// The Unix signal that means about the same.
    pub signal: u8,
    pub reason: &'static str,
    /// What the instruction used, when that is the reason.
    pub address: Option<u64>,
    /// How many instructions ran since the start.
    pub steps: u64,
}

impl Stop {
    pub fn start() -> Self {
        Self { signal: TRAP, reason: "step", address: None, steps: 0 }
    }

    pub fn new(exit: VmExit, steps: u64) -> Self {
        let (signal, reason, address) = match exit {
            VmExit::InstructionLimit => (TRAP, "step", None),
            VmExit::Breakpoint => (TRAP, "breakpoint", None),
            VmExit::Interrupted => (INTERRUPT, "interrupted", None),
            VmExit::UnhandledException((code, value)) => match code {
                Code::ReadUnmapped | Code::ReadPerm => (ACCESS, "read", Some(value)),
                Code::WriteUnmapped | Code::WritePerm => (ACCESS, "write", Some(value)),
                Code::ExecViolation => (ACCESS, "execute", Some(value)),
                Code::DivisionException => (ARITHMETIC, "division", None),
                Code::Syscall => (SYSTEM_CALL, "systemCall", None),
                Code::InvalidInstruction => (ILLEGAL, "notInstruction", None),
                _ => (ILLEGAL, "notSupported", None),
            },
            _ => (ILLEGAL, "notSupported", None),
        };
        Self { signal, reason, address, steps }
    }
}
