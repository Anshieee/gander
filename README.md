# gander

A terminal tool for reading, debugging and emulating binaries. It is at an early stage:
it reads files from the command line, and it has no screen yet.

- [What it does](docs/design/product.md)
- [Roadmap](docs/design/roadmap.md)
- [Decisions](docs/adr/)

## Try it

It opens x86-64 ELF files for now. Types, variables and lines of source come from DWARF. Add `--json` to get JSON.

```sh
bun src/app/main.ts info ./a.out
bun src/app/main.ts imports ./a.out --json
bun src/app/main.ts functions ./a.out
bun src/app/main.ts listing ./a.out main
bun src/app/main.ts switches ./a.out
bun src/app/main.ts type ./a.out "std::string"
bun src/app/main.ts variables ./a.out main
```
