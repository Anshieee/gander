# Write down what you find

Names and comments stay for the user, who sees them in an open gander at once. Always use
`--agent` and say why:

```sh
gander mark ./a.out parse_chunk suspicious --agent --reason "the length is not checked before memcpy"
gander mark ./a.out get16 reviewed --agent --reason "both callers check that there are 2 bytes"
gander comment ./a.out 0x401a58 --remove --agent --reason "the caller checks it"    # the same for rename and mark
gander undo ./a.out --agent        # takes back your last edit, and `redo` does it again
gander comments ./a.out            # what is there already
gander marks ./a.out unmarked      # the functions that nobody read. Without unmarked, the ones with a mark
```

When the code goes on after a call that never comes back, or ends too early, correct it. The answer says which functions changed, are new or are gone. Look at
these, because a function that is gone can have been right:

```sh
gander returns ./a.out fatal never --agent --reason "all its paths call exit"
gander returns ./a.out main+0x40a never --agent --reason "error with a status that is not 0"    # only this call
gander start ./a.out 0x401a20 --agent --reason "a table has this address"      # a function starts here. With no at the end, none does
gander targets ./a.out 0x401b10 table:0x4a2000:60 --agent --reason "cmp eax, 59 before the jump"     # or the targets one by one
gander corrections ./a.out         # what is there already. --remove takes one away
```

To audit a file, read the functions without a mark one by one, and mark each one that you read to the end.
You cannot replace what the user wrote. Name only what you are sure about. If you only suspect it, write a comment that
says so.
