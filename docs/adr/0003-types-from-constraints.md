# Types come from constraints that only add information

Types are part of the model from the start. A call to `strlen(rbx)` adds the
constraint "`rbx` points to `char`". Our own solver keeps limits for each value,
and those limits only become more precise. It does not try alternatives and go
back. The result does not depend on the order of the work.

Each function is solved alone, or with its **Call group**, and publishes a
**Signature**. A generic function such as `memcpy` is applied anew at each call, so
that its callers do not mix their types.

## Considered options

- **Backtracking, as in Swift's solver**: can take very long on a large binary.
- **One solution for the whole binary**: a change anywhere affects everything.
- **angr's `typehoon`**, based on *Polymorphic Type Inference for Machine Code*:
  the closest existing work. We use it as a reference.

## Consequences

- Binaries contradict themselves, for example with casts and unions. A conflict is
  a normal result that the user can see. It is never an error.
- When sources disagree, the order is: user, debug information, type library,
  agent, inference. An observed run is evidence, but it does not prove the general case.
- Recursive types need a depth limit so that solving always ends.
