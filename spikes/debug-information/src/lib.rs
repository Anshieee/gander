//! What do `ms-pdb` and `gimli` give us, and what do they leave out?
pub mod counts;
pub mod dwarf;
pub mod pdb;

pub fn report(data: &[u8]) -> String {
    let result = if data.starts_with(b"Microsoft C/C++") { pdb::report(data) } else { dwarf::report(data) };
    result.map_or_else(|error| format!("error\t{error:#}\n"), |counts| counts.text())
}

/// WebAssembly: get a buffer, fill it, and call `run`. The result is a length followed by text.
#[unsafe(no_mangle)]
pub extern "C" fn buffer(size: usize) -> *mut u8 {
    Box::leak(vec![0u8; size].into_boxed_slice()).as_mut_ptr()
}

/// # Safety
/// `data` must come from `buffer(size)`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn run(data: *const u8, size: usize) -> *const u8 {
    let text = report(unsafe { std::slice::from_raw_parts(data, size) });
    let mut out = (text.len() as u32).to_le_bytes().to_vec();
    out.extend(text.as_bytes());
    Box::leak(out.into_boxed_slice()).as_ptr()
}
