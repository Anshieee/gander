use crate::attributes::{Entry, Source};
use crate::dwarf::is_code;
use crate::output::{Argument, Call, NONE, Output};
use crate::places::{FrameBase, only_register, value_of};
use gimli::AttributeValue;

/// Adds a call of a function, and gives its number. What a function got is often lost when a debugger looks, but not what its caller had.
pub fn add_call<'a>(source: &Source<'a, '_>, entry: &Entry<'a>, base: FrameBase, code: &[u64], output: &mut Output) -> gimli::Result<Option<usize>> {
    let Some(value) = entry.attr_value(gimli::DW_AT_call_return_pc).or_else(|| entry.attr_value(gimli::DW_AT_low_pc)) else { return Ok(None) };
    let Some(returns_to) = source.dwarf.attr_address(source.unit, value)? else { return Ok(None) };
    if returns_to == 0 || !is_code(code, returns_to - 1) { return Ok(None) }
    let first_argument = output.arguments.len() as u32;
    // A call through a pointer: where the caller has the address of the function.
    if let Some(AttributeValue::Exprloc(target)) = entry.attr_value(gimli::DW_AT_call_target).or_else(|| entry.attr_value(gimli::DW_AT_GNU_call_site_target))
        && let Some(place) = value_of(source, target, base, output) {
        output.arguments.push(Argument { register: NONE, parameter: NONE, place });
    }
    output.calls.push(Call { returns_to, first_argument, arguments: output.arguments.len() as u32 - first_argument });
    Ok(Some(output.calls.len() - 1))
}

pub fn add_argument<'a>(source: &Source<'a, '_>, entry: &Entry<'a>, call: usize, base: FrameBase, output: &mut Output) {
    let register = match entry.attr_value(gimli::DW_AT_location) {
        Some(AttributeValue::Exprloc(expression)) => only_register(source, expression),
        _ => None,
    };
    // The compiler can take away a parameter, and then only its entry says which one it is.
    let parameter = source.link(entry, gimli::DW_AT_call_parameter).or_else(|| source.link(entry, gimli::DW_AT_abstract_origin)).and_then(|link| link.place());
    let value = entry.attr_value(gimli::DW_AT_call_value).or_else(|| entry.attr_value(gimli::DW_AT_GNU_call_site_value));
    let Some(AttributeValue::Exprloc(value)) = value else { return };
    if register.is_none() && parameter.is_none() { return }
    let Some(place) = value_of(source, value, base, output) else { return };
    output.arguments.push(Argument { register: register.map_or(NONE, u32::from), parameter: parameter.map_or(NONE, |at| at as u32), place });
    output.calls[call].arguments += 1;
}
