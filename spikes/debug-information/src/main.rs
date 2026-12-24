use std::time::Instant;

fn main() {
    for path in std::env::args().skip(1) {
        let data = std::fs::read(&path).unwrap();
        let start = Instant::now();
        let text = spike_debug_information::report(&data);
        eprintln!("{path}: {:.1} MB in {} ms", data.len() as f64 / 1e6, start.elapsed().as_millis());
        print!("{text}");
    }
}
