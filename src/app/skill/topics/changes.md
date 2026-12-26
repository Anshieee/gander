# Compare two versions of a file

When a program got an update, look at what changed. This is the shortest way to a bug that the new version fixes.

```sh
gander changes ./httpd-1.0 ./httpd-1.1              # the functions, data and strings that are not the same. The old file goes first
gander changes ./httpd-1.0 ./httpd-1.1 parse_chunk  # how the code of that function changed. A name or an address of the old file
gander changes ./httpd-1.0 ./httpd-1.1 0x4a10 0x4b80    # two functions that you choose
```

```
change   kind      old                 new                 note
changed  function  0x4a10 parse_chunk  0x4b80 parse_chunk  131 of 134 instructions are the same, and 9 new
changed  data      0x9120              0x9160              at +0x8: 00100000 -> 00200000
new      string    -                   0x8f02              chunk of %d bytes is too long
```

What only moved is the same: addresses, distances, and names that gander made from them. Read the new strings first, because a fix often has a new message.
`It is probably this function` means that nothing but its similar code says it. A function that is `gone` can also be there with other code: give both addresses to see them together.
A change of one number in `mov edx, 0x644  ; line` is often only the line of the source in an `assert`.
Two functions or two globals can change places in one function only. When gander cannot know which code is the old one, it shows all that use them.

The diff has `-` for the old lines, with their old address, and `+` for the new ones. Lines without a sign have the address of the new file.
A line of the diff such as `(12 equal, now at 0x4c31)` is a block that only moved. `movedStack` has the places of the stack that moved in all the function, and these lines count as equal.

When almost all functions changed, somebody used another compiler or other options. Then start from the new strings and imports.
A fix can be incomplete. Check it with `emulate` or `run` in both files, with the same input.
To move your names and comments to a new version, see `gander skill project`.
