//! The packets that get a program ready, before it runs.
use crate::{
    from_hex,
    libc::Function,
    machine::{Machine, Permissions},
    number, two_numbers,
    world::{Answer, Hook},
};

/// None: the packet is wrong. false: what it asks for is not possible.
pub fn change(machine: &mut Machine, name: &str, value: &str) -> Option<bool> {
    match name {
        "map" => {
            let (range, permissions) = value.rsplit_once(',')?;
            let (at, size) = two_numbers(range)?;
            let has = |letter| permissions.contains(letter);
            return Some(machine.map(at, size, Permissions { read: has('r'), write: has('w'), execute: has('x') }));
        }
        "hook" => return add_hook(machine, value),
        "heap" => return Some(machine.start_heap(number(value)?)),
        "thread" => machine.set_thread_start(number(value)?),
        "result" => {
            let (system_call, result) = two_numbers(value)?;
            machine.set_result(system_call, result);
        }
        "input" => machine.set_input(from_hex(value)?),
        "begin" => machine.begin(),
        _ => return None,
    }
    Some(true)
}

/// `401000;inside;name:malloc`, `7f0000000000;result:5` or `7f0000010000;otherwise:7ff400001000`. false: gander does not know what the function does.
fn add_hook(machine: &mut Machine, text: &str) -> Option<bool> {
    let mut parts = text.split(';');
    let at = number(parts.next()?)?;
    let mut hook = Hook { answer: None, otherwise: None };
    let mut is_inside = false;
    for part in parts {
        match part.split_once(':') {
            None if part == "inside" => is_inside = true,
            Some(("name", name)) => hook.answer = Function::named(name).map(Answer::Simulation),
            Some(("result", value)) => hook.answer = Some(Answer::Result(number(value)?)),
            Some(("otherwise", at)) => hook.otherwise = Some(number(at)?),
            _ => return None,
        }
    }
    Some((hook.answer.is_some() || hook.otherwise.is_some()) && machine.add_hook(at, hook, is_inside))
}
