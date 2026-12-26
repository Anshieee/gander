# A discovery queue publishes facts, and requests compute on them

**Status: partly done.** The **Discovery queue** exists (`src/engine/discovery/walker.ts`). It
runs in stages, and a later stage can add work for functions that were already read. It
does not publish **Batches**. **Requests** with recorded dependencies are not done: a **Correction** runs
the whole discovery again. The rest of this page is the design.

A **Discovery queue** finds code and publishes **Facts** in batches. Everything
that is computed from those facts is a **Request**: it is answered when someone
asks, it is remembered, and its dependencies are recorded. When a fact changes,
only the answers that depend on it are computed again. What is on screen comes
first.

## Considered options

- **Passes in a fixed order**: simple, but later passes have to send information
  back, and one change by the user means running a lot again.
- **Requests for everything**, as in Swift's request evaluator: a compiler has all
  its source at the start, but we discover code as we go. "Who calls this
  function?" would change with every new function.
- **Swift's constraint solver steps**: made for trying alternatives and going
  back, which we do not need.

## Consequences

These come from `spikes/evaluator`:

- A request for a function that is not discovered yet answers "unknown". It never
  starts the discovery of all its callees. This keeps the first screen fast.
- Functions that call each other are one request, so a cycle between requests is
  a bug.
- Each batch is larger than the last one. Batches of a fixed size make the
  grouping of the call graph quadratic: 50 s instead of 1.4 s on 28 MB of code.
- Remembered answers use memory: 544 MB for 225,000 functions. Large results need
  a compact form or a limit.
- The main danger is a dependency that is not recorded, because the screen then
  shows old data and nothing fails. A test must compare the incremental result
  with an analysis from scratch.
