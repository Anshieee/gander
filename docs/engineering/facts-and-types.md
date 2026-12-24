# Facts and types

These rules come from the fowl compiler and are adapted to binaries.

## Every discovered fact ends in a type

Code that learns something returns it as a typed value. Later code reads the value.
It does not work the fact out again from a name, from text, or from raw bytes.

```ts
// no: every reader decides again what an import is
if (symbol.address === 0n && symbol.name.startsWith("__imp_")) { ... }

// yes: the loader decided it once
type CallTarget =
  | { kind: "function"; address: Address }
  | { kind: "import"; import: ImportId }
  | { kind: "unresolved"; reason: UnresolvedReason };
```

The disassembly text on screen is an output. No analysis reads it.

## Each fact has one owner

One piece of code decides a fact and stores it in one place. When a result is
wrong, find the owner and fix it there. If a fix must be repeated in each reader,
it is in the wrong place.

## Claims and decisions are different types

In a compiler, one source decides the type of a name. For a binary, several
sources can disagree. The PDB can say `char *` while the calls suggest `FILE *`.

- A **Claim** is what one source says. It keeps its origin, and nobody deletes it
  because another claim won.
- The **decision** is the result of all claims. One function computes it.

```ts
type Origin = "user" | "debugInfo" | "library" | "agent" | "inferred" | "observed";
interface Claim<T> { value: T; origin: Origin }
type Decision<T> =
  | { kind: "unknown" }
  | { kind: "decided"; value: T; from: Claim<T> }
  | { kind: "conflict"; chosen: Claim<T>; against: readonly Claim<T>[] };
```

A failed analysis gives `unknown`. It never gives a guess that looks like a fact.

## A rule every reader must remember belongs in the type

You are about to break this rule when you write one of these:

- **A comment that limits a field**, such as "only set when kind is import". Give
  the field only to the case that has it.
- **Two fields that must agree**, such as a flag and an optional value. Use one
  union type.
- **A `bigint`, `number` or `string` whose meaning is only in its name.** A file
  offset and an address are easy to swap, so they are different types:

  ```ts
  type Address = bigint & { readonly brand: "Address" };
  type FileOffset = bigint & { readonly brand: "FileOffset" };
  ```

- **A `default:` in a switch over a union.** Name every case, so that the compiler
  reports a new one.
- **The same check in a second reader.** Check once, where the value is built.
- **A `boolean` parameter that chooses what a function does.** Use two functions,
  or a named option.

Prefer a type that cannot hold the bad state. If that type is harder to read than
the problem it solves, check once in the function that builds the value.

## Input and bugs fail in different ways

- A bad file, a lost connection or a missing symbol is normal. It is part of the
  return type, and it has a **Diagnostic**.
- A broken rule inside gander is a bug. It throws.

## Decide in pure functions

Code that decides takes values and returns a value. Separate code reads files,
talks to a debugger, or draws. The decisions are then easy to test.
