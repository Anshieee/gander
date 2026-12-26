//! Why a program does not run now.
use icicle_vm::{VmExit, cpu::ExceptionCode as Code};

use crate::memory::Fault;

const INTERRUPT: u8 = 2;
const ILLEGAL: u8 = 4;
const TRAP: u8 = 5;
const ARITHMETIC: u8 = 8;
const ACCESS: u8 = 11;
const SYSTEM_CALL: u8 = 31;

#[derive(Clone, Copy, PartialEq)]
pub enum Reason {
    /// It ran as many instructions as someone asked for.
    Step,
    Breakpoint,
    Interrupted,
    Fault(Fault),
    /// There is no code at this address.
    Execute(u64),
    Division,
    SystemCall,
    NotInstruction,
    NotSupported,
}

impl Reason {
    pub fn of(exit: VmExit) -> Self {
        match exit {
            VmExit::InstructionLimit => Self::Step,
            VmExit::Breakpoint => Self::Breakpoint,
            VmExit::Interrupted => Self::Interrupted,
            VmExit::OutOfMemory => Self::Fault(Fault::TooMuch),
            VmExit::UnhandledException((code, value)) => match code {
                Code::ReadUnmapped | Code::ReadPerm => Self::Fault(Fault::Read(value)),
                Code::WriteUnmapped | Code::WritePerm => Self::Fault(Fault::Write(value)),
                Code::ExecViolation => Self::Execute(value),
                Code::DivisionException => Self::Division,
                Code::Syscall => Self::SystemCall,
                Code::InvalidInstruction => Self::NotInstruction,
                _ => Self::NotSupported,
            },
            _ => Self::NotSupported,
        }
    }

    /// The Unix signal that means about the same, and the name that the client knows.
    pub fn describe(self) -> (u8, &'static str) {
        match self {
            Self::Step => (TRAP, "step"),
            Self::Breakpoint => (TRAP, "breakpoint"),
            Self::Interrupted => (INTERRUPT, "interrupted"),
            Self::Fault(Fault::Read(_)) => (ACCESS, "read"),
            Self::Fault(Fault::Write(_)) => (ACCESS, "write"),
            Self::Fault(Fault::Free(_)) => (ACCESS, "free"),
            Self::Fault(Fault::TooMuch) => (ACCESS, "memory"),
            Self::Execute(_) => (ACCESS, "execute"),
            Self::Division => (ARITHMETIC, "division"),
            Self::SystemCall => (SYSTEM_CALL, "systemCall"),
            Self::NotInstruction => (ILLEGAL, "notInstruction"),
            Self::NotSupported => (ILLEGAL, "notSupported"),
        }
    }

    /// What the instruction used, when that is the reason.
    pub fn address(self) -> Option<u64> {
        match self {
            Self::Fault(Fault::Read(at) | Fault::Write(at) | Fault::Free(at)) | Self::Execute(at) => Some(at),
            _ => None,
        }
    }
}

pub struct Stop {
    pub reason: Reason,
    /// How many instructions ran since the start.
    pub steps: u64,
}
