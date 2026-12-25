//! One program that Icicle runs, which can go back.
use std::{
    path::Path,
    sync::{Arc, atomic::{AtomicBool, Ordering}},
};

use icicle_vm::{
    Vm, VmExit,
    cpu::{Config, mem::{Mapping, perm}},
};

use crate::{
    history::{Change, History},
    registers,
    stop::Stop,
    x86,
};

const PAGE: u64 = 0x1000;
/// After going back so far, the next steps back start from a new snapshot this many steps before.
const NEAR: u64 = 1000;

pub struct Permissions {
    pub read: bool,
    pub write: bool,
    pub execute: bool,
}

pub struct Machine {
    vm: Vm,
    history: History,
    pub last_stop: Stop,
}

impl Machine {
    /// `processors`: the folder with the descriptions of Ghidra.
    pub fn new(processors: &Path) -> Self {
        let mut vm = icicle_vm::build_with_path(&Config::from_target_triple("x86_64-none"), processors).expect("the descriptions of the processors");
        x86::add_to(&mut vm);
        Self { vm, history: History::default(), last_stop: Stop::start() }
    }

    /// Stops the program when something sets it.
    pub fn interrupt(&self) -> Arc<AtomicBool> {
        self.vm.interrupt_flag.clone()
    }

    /// Adds memory with zeros, in whole pages. false: there is something already.
    pub fn map(&mut self, at: u64, size: u64, permissions: Permissions) -> bool {
        let mut bits = perm::MAP | perm::INIT;
        for (has, bit) in [(permissions.read, perm::READ), (permissions.write, perm::WRITE), (permissions.execute, perm::EXEC)] {
            bits |= if has { bit } else { 0 };
        }
        self.change(Change::Map { at, size, permissions: bits })
    }

    /// Takes whole pages away. false: some of them do not exist.
    pub fn unmap(&mut self, at: u64, size: u64) -> bool {
        self.change(Change::Unmap { at, size })
    }

    /// Writes also where the program cannot. false: there is no memory, or it is code that Icicle may have translated.
    pub fn write(&mut self, at: u64, bytes: &[u8]) -> bool {
        if !self.history.is_empty() && self.vm.cpu.mem.get_perm(at) & perm::EXEC != 0 {
            return false;
        }
        self.change(Change::Write { at, bytes: bytes.into() })
    }

    pub fn set_register(&mut self, number: usize, value: &[u8]) -> bool {
        self.change(Change::Register { number, value: value.into() })
    }

    pub fn read(&mut self, at: u64, size: u64) -> Option<Vec<u8>> {
        let mut bytes = vec![0; usize::try_from(size).ok()?];
        self.vm.cpu.mem.read_bytes(at, &mut bytes, perm::NONE).ok()?;
        Some(bytes)
    }

    pub fn registers(&mut self) -> Vec<Vec<u8>> {
        registers::read_all(&mut self.vm.cpu)
    }

    pub fn set_breakpoint(&mut self, at: u64, is_on: bool) {
        if is_on { self.vm.add_breakpoint(at) } else { self.vm.remove_breakpoint(at) };
    }

    pub fn run(&mut self) -> &Stop {
        self.prepare();
        let mut exit = VmExit::InstructionLimit;
        // The breakpoint of the instruction where the program stopped does not count again.
        let at = self.vm.cpu.read_pc();
        if self.vm.remove_breakpoint(at) {
            exit = self.vm.step(1);
            self.vm.add_breakpoint(at);
        }
        if exit == VmExit::InstructionLimit {
            exit = self.vm.run();
        }
        self.stopped(exit)
    }

    pub fn step(&mut self) -> &Stop {
        self.prepare();
        let exit = self.vm.step(1);
        self.stopped(exit)
    }

    /// Goes back one instruction. At the start nothing changes.
    pub fn step_back(&mut self) -> &Stop {
        self.back_to(self.vm.cpu.icount().saturating_sub(1))
    }

    /// Goes back to where the program was after so many steps.
    pub fn back_to(&mut self, steps: u64) -> &Stop {
        let exit = self.go_back_to(steps.min(self.vm.cpu.icount()));
        self.stopped(exit)
    }

    fn prepare(&mut self) {
        let steps = self.vm.cpu.icount();
        self.history.forget_after(steps);
        if self.history.needs_snapshot() {
            self.history.add_snapshot(steps, self.vm.snapshot());
        }
    }

    fn stopped(&mut self, exit: VmExit) -> &Stop {
        // Icicle stops in the middle of the instruction that cannot run. A processor goes back to its start.
        if self.vm.is_mid_instruction() {
            self.go_back_to(self.vm.cpu.icount() - 1);
        }
        self.last_stop = Stop::new(exit, self.vm.cpu.icount());
        &self.last_stop
    }

    /// Runs the program again from a snapshot, with the changes of the client.
    fn go_back_to(&mut self, steps: u64) -> VmExit {
        let Some((snapshot, changes)) = self.history.way_to(steps) else { return VmExit::InstructionLimit };
        self.vm.restore(&snapshot);
        // What already ran once does not stop at them now.
        let breakpoints = self.vm.breakpoints();
        for at in &breakpoints {
            self.vm.remove_breakpoint(*at);
        }
        for (at, change) in changes {
            self.run_to(at);
            self.apply(&change);
        }
        if steps - self.vm.cpu.icount() > 2 * NEAR {
            self.run_to(steps - NEAR);
            self.history.add_snapshot(steps - NEAR, self.vm.snapshot());
        }
        let exit = self.run_to(steps);
        for at in breakpoints {
            self.vm.add_breakpoint(at);
        }
        exit
    }

    /// Runs what already ran once.
    fn run_to(&mut self, steps: u64) -> VmExit {
        if self.vm.cpu.icount() == steps {
            return VmExit::InstructionLimit;
        }
        self.vm.icount_limit = steps;
        let exit = loop {
            match self.vm.run() {
                // It is for what the client sees, and stopping here would leave a wrong state.
                VmExit::Interrupted => self.vm.interrupt_flag.store(false, Ordering::Relaxed),
                exit => break exit,
            }
        };
        self.vm.icount_limit = u64::MAX;
        exit
    }

    fn change(&mut self, change: Change) -> bool {
        let steps = self.vm.cpu.icount();
        let is_possible = self.apply(&change);
        // Before the program runs, the first snapshot has everything.
        if is_possible && !self.history.is_empty() {
            self.history.forget_after(steps);
            self.history.add_change(steps, change);
        }
        is_possible
    }

    fn apply(&mut self, change: &Change) -> bool {
        let cpu = &mut self.vm.cpu;
        match change {
            Change::Map { at, size, permissions } => {
                let start = at & !(PAGE - 1);
                let Some(end) = at.checked_add(*size).and_then(|end| end.checked_next_multiple_of(PAGE)) else { return false };
                cpu.mem.map_memory_len(start, end - start, Mapping { perm: *permissions, value: 0 })
            }
            Change::Unmap { at, size } => cpu.mem.unmap_memory_len(*at, *size),
            Change::Write { at, bytes } => cpu.mem.write_bytes(*at, bytes, perm::NONE).is_ok(),
            Change::Register { number, value } => registers::write(cpu, *number, value),
        }
    }
}
