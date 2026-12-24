// PROTOTYPE. Uses Icicle as a library: run one function, step back, find a crash, lift code.
mod arm64;

use std::time::Instant;

use pcode::PcodeDisplay;
use icicle_vm::{
    cpu::{lifter::InstructionLifter, mem::{perm, Mapping}, Config, ValueSource},
    Vm, VmExit,
};
use object::{Object, ObjectSegment, ObjectSymbol};

const BUFFER: u64 = 0x5000_0000;
const STACK: u64 = 0x6000_0000;
const RETURN: u64 = 0x7000_0000;

struct Names { args: [&'static str; 3], result: &'static str, sp: &'static str, all: Vec<String> }

struct Machine { vm: Vm, arm: bool, names: Names, symbols: Vec<(String, u64)> }

impl Machine {
    fn new(path: &str, arm: bool, jit: bool) -> Self {
        let mut config = Config::from_target_triple(if arm { "aarch64-none" } else { "x86_64-none" });
        config.enable_jit = jit;
        let mut vm = icicle_vm::build(&config).expect("build");
        if arm {
            for (name, helper) in arm64::HELPERS {
                let Some(id) = vm.cpu.arch.sleigh.get_userop(name) else { eprintln!("Ghidra has no operation {name}"); continue };
                vm.cpu.set_helper(id, *helper);
            }
        }
        let data = std::fs::read(path).unwrap();
        let file = object::File::parse(&*data).unwrap();
        for segment in file.segments() {
            let start = segment.address() & !0xfff;
            let end = (segment.address() + segment.size() + 0xfff) & !0xfff;
            vm.cpu.mem.map_memory(start, end, Mapping { perm: perm::READ | perm::WRITE | perm::EXEC, value: 0 });
            vm.cpu.mem.write_bytes(segment.address(), segment.data().unwrap(), perm::NONE).unwrap();
        }
        for (at, size) in [(BUFFER, 0x200000), (STACK, 0x10000)] {
            vm.cpu.mem.map_memory_len(at, size, Mapping { perm: perm::READ | perm::WRITE, value: 0 });
        }
        vm.cpu.mem.map_memory_len(RETURN, 0x1000, Mapping { perm: perm::READ | perm::EXEC, value: 0 });
        vm.add_breakpoint(RETURN);
        let names = if arm {
            Names { args: ["x0", "x1", "x2"], result: "x0", sp: "sp", all: (0..31).map(|i| format!("x{i}")).chain(["sp".into()]).collect() }
        } else {
            let all = "RAX RBX RCX RDX RSI RDI RBP RSP R8 R9 R10 R11 R12 R13 R14 R15 CF ZF SF OF XMM0 XMM1";
            Names { args: ["RDI", "RSI", "RDX"], result: "RAX", sp: "RSP", all: all.split(' ').map(String::from).collect() }
        };
        let symbols = file.symbols().filter_map(|s| Some((s.name().ok()?.to_string(), s.address()))).collect();
        Self { vm, arm, names, symbols }
    }

    fn set(&mut self, name: &str, value: u64) {
        let var = self.vm.cpu.arch.sleigh.get_varnode(name).unwrap();
        self.vm.cpu.write_reg(var, value);
    }

    fn get(&mut self, name: &str) -> u128 {
        let var = self.vm.cpu.arch.sleigh.get_varnode(name).unwrap();
        if var.size == 16 { self.vm.cpu.read_var::<u128>(var) } else { self.vm.cpu.read_reg(var) as u128 }
    }

    /// Sets up a call by the normal calling convention. The function returns to a breakpoint.
    fn prepare(&mut self, function: &str, args: [u64; 3]) {
        let address = self.symbols.iter().find(|(name, _)| name == function).unwrap().1;
        for i in 0..3 { self.set(self.names.args[i], args[i]); }
        let mut sp = STACK + 0xf000;
        if self.arm { self.set("x30", RETURN); } else {
            sp -= 8;
            self.vm.cpu.mem.write_bytes(sp, &RETURN.to_le_bytes(), perm::NONE).unwrap();
        }
        self.set(self.names.sp, sp);
        self.vm.cpu.exception.clear();
        self.vm.cpu.write_pc(address);
    }

    fn state(&mut self) -> (u64, Vec<u128>, u64) {
        let registers = self.names.all.clone().iter().map(|name| self.get(name)).collect();
        (self.vm.cpu.read_pc(), registers, self.buffer_hash())
    }

    fn buffer_hash(&mut self) -> u64 {
        let mut bytes = [0u8; 256];
        self.vm.cpu.mem.read_bytes(BUFFER, &mut bytes, perm::NONE).unwrap();
        bytes.iter().fold(14695981039346656037, |h, b| (h ^ *b as u64).wrapping_mul(1099511628211))
    }

    fn fill(&mut self, s: &mut u64) {
        let bytes: Vec<u8> = (0..256).map(|_| { *s ^= *s << 13; *s ^= *s >> 7; *s ^= *s << 17; *s as u8 }).collect();
        self.vm.cpu.mem.write_bytes(BUFFER, &bytes, perm::NONE).unwrap();
    }
}

/// Prints the same lines as the native program.
fn check(machine: &mut Machine) {
    for function in ["crc", "sort", "divide", "floats", "vectors", "bits"] {
        let mut s = 88172645463325252u64;
        for i in 0..200 {
            machine.fill(&mut s);
            machine.prepare(function, [BUFFER, 1 + s % 255, s]);
            let exit = machine.vm.run();
            let result = machine.get(machine.names.result);
            let hash = machine.buffer_hash();
            if exit == VmExit::Breakpoint { println!("{function} {i} {result:016x} {hash:016x}") } else { println!("{function} {i} {exit:?} pc={:#x}", machine.vm.cpu.read_pc()) }
        }
    }
}

/// Records every state going forward, then goes back and compares.
fn back(machine: &mut Machine) {
    let mut s = 88172645463325252u64;
    machine.fill(&mut s);
    machine.prepare("sort", [BUFFER, 200, 7]);
    machine.vm.save_snapshot();
    let mut states = vec![machine.state()];
    while machine.vm.step(1) == VmExit::InstructionLimit { let state = machine.state(); states.push(state); }
    let steps = states.len() - 1;
    let (mut wrong, mut at) = (0, steps);
    let mut slowest = 0.0f64;
    let start = Instant::now();
    for i in 0..400 {
        let count = if i % 4 == 0 { 1 + (i * 7919) % at.max(2).min(5000) } else { 1 }.min(at);
        if count == 0 { break; }
        let t = Instant::now();
        machine.vm.step_back(count as u64).expect("step back");
        slowest = slowest.max(t.elapsed().as_secs_f64() * 1e3);
        at -= count;
        if machine.state() != states[at] { wrong += 1; }
    }
    println!("{steps} steps recorded, 400 jumps back to step {at}, wrong states {wrong}, average {:.2} ms, slowest {slowest:.2} ms", start.elapsed().as_secs_f64() * 1e3 / 400.0);
    machine.vm.goto_icount(machine.vm.cpu.icount() - at as u64);
    println!("back at the start: {}", machine.state() == states[0]);
}

/// Prints the same lines as arm64-ops.c, then runs the instructions that must stop.
fn ops(machine: &mut Machine, list: &str) {
    let list = std::fs::read_to_string(list).unwrap();
    let (good, refused) = list.split_once("\n--\n").unwrap();
    let count = good.lines().count();
    let mut s = 88172645463325252u64;
    for op in 0..count + refused.lines().count() {
        for i in 0..if op < count { 100 } else { 1 } {
            machine.fill(&mut s);
            machine.prepare(&format!("op_{op}"), [BUFFER, 0, 0]);
            let exit = machine.vm.run();
            let mut bytes = [0u8; 64];
            machine.vm.cpu.mem.read_bytes(BUFFER, &mut bytes, perm::NONE).unwrap();
            let text = bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
            if op >= count { eprintln!("{}: {exit:?}", refused.lines().nth(op - count).unwrap()); }
            else if exit == VmExit::Breakpoint { println!("{op} {i} {text}"); }
            else { println!("{op} {i} {exit:?}"); }
        }
    }
}

fn crash(machine: &mut Machine) {
    machine.prepare("crash", [BUFFER, 0, 0x1234]);
    println!("{:?} at pc {:#x}", machine.vm.run(), machine.vm.cpu.read_pc());
}

fn speed(machine: &mut Machine) {
    machine.vm.cpu.mem.write_bytes(BUFFER, &vec![0x5a; 0x200000], perm::NONE).unwrap();
    for round in 0..2 {
        machine.prepare("crc", [BUFFER, 0x200000, 1]);
        let (before, t) = (machine.vm.cpu.icount(), Instant::now());
        let exit = machine.vm.run();
        let count = machine.vm.cpu.icount() - before;
        println!("round {round}: {exit:?}, {:.0} million instructions/s", count as f64 / t.elapsed().as_secs_f64() / 1e6);
    }
}

/// Translates the instructions at the given offsets to p-code. ARM64 needs no list.
fn lift(machine: &mut Machine, path: &str, offsets: Option<&String>) {
    let code = std::fs::read(path).unwrap();
    let base = 0x1_0000_0000u64;
    machine.vm.cpu.mem.map_memory_len(base, (code.len() as u64 + 0xfff) & !0xfff, Mapping { perm: perm::READ | perm::EXEC, value: 0 });
    machine.vm.cpu.mem.write_bytes(base, &code, perm::NONE).unwrap();
    let offsets: Vec<u64> = match offsets {
        Some(list) => std::fs::read(list).unwrap().chunks(4).map(|c| u32::from_le_bytes(c.try_into().unwrap()) as u64).collect(),
        None => (0..code.len() as u64 - 16).step_by(4).collect(),
    };
    let mut lifter = InstructionLifter::new();
    lifter.set_context(machine.vm.cpu.arch.isa_mode_context[0]);
    let (mut good, mut ops) = (0u64, 0usize);
    let mut problems = std::collections::BTreeMap::<String, u64>::new();
    let mut missing_ops = std::collections::BTreeMap::<String, u64>::new();
    let t = Instant::now();
    for offset in &offsets {
        let mut problem = None;
        match lifter.lift(&mut *machine.vm.cpu, base + offset) {
            Ok(_) => {
                good += 1;
                if lifter.lifted.instructions.iter().any(|i| matches!(i.op, pcode::Op::Invalid)) { problem = Some("invalid"); }
                ops += lifter.lifted.instructions.len();
                let missing = lifter.lifted.instructions.iter().find_map(|i| match i.op {
                    pcode::Op::PcodeOp(id) if !can_run(&machine.vm, id) => Some(id),
                    _ => None,
                });
                if let Some(id) = missing {
                    problem = Some("opaque");
                    let name = machine.vm.cpu.arch.sleigh.get_user_ops().nth(id as usize).unwrap_or("?").to_string();
                    *missing_ops.entry(name).or_insert(0) += 1;
                }
            }
            Err(_) => problem = Some("failed"),
        }
        if let Some(problem) = problem {
            let name = lifter.disasm.split_whitespace().next().unwrap_or("?");
            *problems.entry(format!("{problem} {}", name)).or_insert(0) += 1;
        }
    }
    let seconds = t.elapsed().as_secs_f64();
    let count = |kind: &str| problems.iter().filter(|(k, _)| k.starts_with(kind)).map(|(_, n)| n).sum::<u64>();
    println!("{} instructions in {seconds:.2} s, {:.1} operations each, failed {}, with an opaque operation {}", offsets.len(), ops as f64 / good as f64, count("failed"), count("opaque") + count("invalid"));
    let mut list: Vec<_> = problems.into_iter().collect();
    list.sort_by_key(|(_, n)| std::cmp::Reverse(*n));
    println!("  {:?}", &list[..list.len().min(14)]);
    let mut list: Vec<_> = missing_ops.into_iter().collect();
    list.sort_by_key(|(_, n)| std::cmp::Reverse(*n));
    println!("  operations the emulator cannot run: {list:?}");
}

/// True when the emulator has code for the operation. The most common entry in the table is the
/// function that reports a missing operation. Its address is not the same in every crate.
fn can_run(vm: &Vm, id: pcode::PcodeOpId) -> bool {
    static MISSING: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    let missing = *MISSING.get_or_init(|| {
        let mut counts = std::collections::HashMap::<usize, usize>::new();
        for helper in &vm.cpu.helpers { *counts.entry(*helper as usize).or_default() += 1; }
        counts.into_iter().max_by_key(|(_, n)| *n).unwrap().0
    });
    vm.lifter.op_injectors.contains_key(&id) || vm.cpu.helpers.get(id as usize).is_some_and(|helper| *helper as usize != missing)
}

fn show(machine: &mut Machine, function: &str) {
    let mut at = match function.strip_prefix("0x") {
        Some(hex) => u64::from_str_radix(hex, 16).unwrap(),
        None => machine.symbols.iter().find(|(name, _)| name == function).unwrap().1,
    };
    let mut lifter = InstructionLifter::new();
    lifter.set_context(machine.vm.cpu.arch.isa_mode_context[0]);
    for _ in 0..6 {
        let text = lifter.disasm(&mut *machine.vm.cpu, at).unwrap().to_string();
        let next = lifter.lift(&mut *machine.vm.cpu, at).unwrap();
        println!("{at:#x} {text}");
        for op in &lifter.lifted.instructions { println!("    {}", op.display(&machine.vm.cpu.arch.sleigh)); }
        at = next;
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let t = Instant::now();
    let mut machine = Machine::new(&args[2], args[3] == "arm64", std::env::var("NO_JIT").is_err());
    eprintln!("machine ready in {:.0} ms", t.elapsed().as_secs_f64() * 1e3);
    match args[1].as_str() {
        "check" => check(&mut machine),
        "back" => back(&mut machine),
        "ops" => ops(&mut machine, &args[4]),
        "crash" => crash(&mut machine),
        "speed" => speed(&mut machine),
        "lift" => lift(&mut machine, &args[4], args.get(5)),
        "show" => show(&mut machine, &args[4]),
        other => panic!("unknown mode {other}"),
    }
}
