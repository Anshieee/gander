# Do a discovery queue and a request evaluator work together?

**Answer: yes**, with batches that grow. The decision is in
[ADR 0002](../../docs/adr/0002-discovery-queue-and-requests.md).

```sh
bun spikes/evaluator/run.ts <thin ARM64 Mach-O file>
bun spikes/evaluator/memory.ts <file> scratch
bun spikes/evaluator/memory.ts <file> evaluator
```

The spike decodes real ARM64 code, follows calls, and spreads simple types from functions
such as `malloc` and `strlen` through the call graph.

Measured on an M1 Max with Bun 1.4.5, after warming up:

| | clangd | mlir-transform-opt |
|---|---|---|
| Code | 7.7 MB | 28.3 MB |
| Functions | 29,783 | 224,944 |
| Without evaluator | 227 ms | 993 ms |
| With evaluator, growing batches | 293 ms | 1435 ms |
| With evaluator, batches of 256 | 1299 ms | 51,014 ms |
| Entry point before discovery | 0.24 ms | 0.47 ms |
| Entry point after a signature edit (95%) | 0.70 ms | 0.68 ms |
| Whole file after a signature edit (95%) | 5.8 ms | 53 ms |
| Memory kept | 92 MB | 544 MB |

The result was the same as an analysis from scratch after 300 edits, after undoing them, and
with a shuffled discovery order. When one kind of dependency was left out on purpose, the
comparison found it.

## What it does not show

- The type analysis is much simpler than the real one: a few bits for each value, no structs,
  and nothing kept across jumps. Real work will take longer and use more memory.
- It reads ARM64 with a tiny decoder. Capstone may be much slower.
- Function ends come from the file. Discovery of unknown functions and jump tables is not tested.
- It has one image. The keys of a project with many images are not tested.
- Everything runs in one thread. Moving results from a Worker to the screen is not measured.
