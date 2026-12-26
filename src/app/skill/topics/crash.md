# Start from a crash

```sh
gander crash ./a.out asan.txt      # a log of ASan, Valgrind, gdb, systemd, glibc or the kernel of Linux
gander crash ./driver.ko dmesg.txt    # a crash of the kernel in a module
gander crash ./a.out core --libraries ./rootfs    # a core dump of Linux
```

It gives the instruction of each call in the log. A core dump has one stack for each thread. The first stack is the crash, and the others say, for example, who freed
the memory. `address` is null for code of other files:
give the file in `module` in the place of `./a.out` to see that code. The log must have the name of the file that you give, or its build ID.
A core dump is also a file for `strings`, `bytes`, `uses`, `mappings` and `sections`: it is the memory of the process at the crash.

```sh
gander strings core "select "           # the texts in the heap, the stacks and the data, and the pointers to each one
gander bytes core 0x636888 64           # an address of the process
gander bytes core "/usr/bin/app+0x21dd88" 8    # a distance from the start of a file. sections shows the names, also those of the stacks
gander uses core 0x636888               # which places of memory have this address
```

`heap` reads the blocks of malloc from glibc, also without symbols. When `free` or `malloc` crashes, it says where the heap is broken:

```sh
gander heap core                # each heap, and the first broken block. Most times the block before it wrote too much
gander heap core 0x642f80       # the block that has this address, with the ones next to it, their bytes and who points to them
gander heap core all --limit 50
```

`cached` is a block that the program freed and that waits in the cache of its thread. A small one that waits in another list looks `used`.

A core dump needs the libraries of the computer that crashed. Without one, the calls end there, and `title` says which file is missing.
