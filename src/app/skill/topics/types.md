# Say which types a program has

When you know what a struct has inside, declare it in C, and say which functions take it. This is worth more than a
comment, because gander takes the type to the callers and to the functions that they call:

```sh
gander declare ./a.out "struct conn { int fd; char *buf; long used; };" --agent --reason "fd goes to read, and buf + used is where it writes"
gander declare ./a.out 0x401a20 "int parse(struct conn *c)" --agent --reason "it reads all three members"
gander function ./a.out 0x401b00      # a caller now shows conn->fd, and `fromOthers` says where the type came from
gander declare ./a.out --remove "struct conn" --agent --reason "the third member is not a length"
```

When you do not know the struct yet, declare only the function. The code then shows `c+0x10` where the struct says nothing, and you can add one member at a time:

```sh
gander declare ./a.out 0x401a20 "int parse(struct conn *c)" --agent --reason "all its callers pass the same pointer"
gander field ./a.out conn 0x10 "long used" --agent --reason "it is added to buf before read"
gander field ./a.out conn 0x10 length --agent --reason "a better name"
```

Otherwise, declare the types first and then the functions. Start with a function that has many callers. Do not declare a function that takes any
pointer (`void *`) as one that takes your struct: all its callers would get a wrong type. When two functions disagree, gander shows no type and says who says
what, and then one of the declarations is probably wrong. It needs `zig`, or a clang in `GANDER_CC`.

When the program uses a library, look for its headers first, because they are worth hundreds of declarations:

```sh
gander include ./a.out openssl/ssl.h -I ./openssl/include --agent --reason "it imports SSL_read"
gander include ./a.out pcre2.h -I ./pcre2 -D PCRE2_CODE_UNIT_WIDTH=8 --agent --reason "it imports pcre2_match_8"
gander types ./a.out          # `source` is the header and the line of each type
```

The imports and symbols with the name of a function of the header get its types. In a program without symbols, `rename` a function
to the name in the header, such as `inflate`, and it gets the signature too. Another version of the library can have other
members, so compare a few offsets with the code before you trust them.
