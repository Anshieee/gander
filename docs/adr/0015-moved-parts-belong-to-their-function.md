# Code that the compiler moved away belongs to its function

GCC moves the code of a function that runs rarely to another place, with a symbol such as `parse.cold` and rules of its own in
`.eh_frame`. It looks like a function, but it starts with the registers and the stack of `parse`. gander puts it in `parse`: one
entry in the list, one graph for the values and types, and one listing with the part at the end.

```
array_get_index_ext
  0x21290  push r15
  ...
  0x1dea8  array_get_index_ext.cold:
  0x1dea8  mov esi, dword ptr [rax + 8]     ; data_unset->key.used
```

A piece of code is a part when all of this is true:

- It has a name such as `parse.cold`, or `.eh_frame` says that the stack at its start is not the one after a call.
- Only one function jumps to it, to its start or to its middle.
- Nothing calls it.

In the corpus, files with symbols have 1522 parts. This finds them all, and nothing else in those files. Files without symbols have 270 more.

## Considered options

- **Two functions, where the part starts with the registers of the jump**: more than half of the jumps go to the middle of a part, and many parts jump back.
- **Two functions in the list, with one graph for the values**: people would still read one function in two places.
- **Also the code that jumps to the middle of the only function that jumps to it**: this would put `__memmove_avx_unaligned` in the function
  next to it, and `operator new` in one of its other versions.

IDA has the same idea, function chunks, and joins a part that has one owner. Ghidra makes no function from a `.cold` symbol since 12.2.

## Consequences

- A part has no place in the list of functions. Its name still leads to it, and a use in it says `parse.cold+0x5`.
  Without a symbol the name is `parse.cold_401000`, with the address of the part.
- The analysis finds the parts at its end, because a later call can show that one is a function. Until then they are in the list.
- gander sees that more functions never return, such as `std::terminate`, because it reads all their paths together.
- Without symbols, a part that starts with an empty stack looks like a function that another one ends with, and stays apart: 24 of 1522 in the corpus.
- The addresses of a listing do not always grow, because most parts are before their function. `rowOrder.ts` gives the order.
