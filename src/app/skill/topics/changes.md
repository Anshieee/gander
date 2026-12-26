# Compare two versions of a file

When a program got an update, look at what changed. This is the shortest way to a bug that the new version fixes.

```sh
gander changes ./httpd-1.0 ./httpd-1.1              # the functions, data and strings that are not the same. The old file goes first
gander changes ./httpd-1.0 ./httpd-1.1 parse_chunk  # how the code of that function changed. A name or an address of the old file
gander changes ./httpd-1.0 ./httpd-1.1 0x4a10 0x4b80    # two functions that you choose
```

```
change   kind      old              new              note
changed  function  0x7650 sub_7650  0x7650 sub_7650  579 of 670 instructions are the same
new      string    -                0xec38           options <%s> require roughly a blksize of %d for the OACK.
```

What only moved is the same: addresses, distances, and names that gander made from them. Read the new strings first, because a fix often has a new message.
`It is probably this function` means that nothing but its similar code says it. A function that is `gone` can also be there with other code: give both addresses to see them together.
A change of one number in `mov edx, 0x644  ; line` is often only the line of the source in an `assert`.

The diff has `-` for the old lines, with their old address, and `+` for the new ones. Lines without a sign have the address of the new file.
`movedStack` has the places of the stack that moved in all the function, and these lines count as equal. A compiler can put a block in another
place, and then it is there twice, with `-` and with `+`: look for what only one of them has.

When almost all functions changed, somebody used another compiler or other options. Then start from the new strings and imports.
A fix can be incomplete. Check it with `emulate` or `run` in both files, with the same input.
To move your names and comments to a new version, see `gander skill project`.
