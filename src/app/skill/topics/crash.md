# Start from a crash

```sh
gander crash ./a.out asan.txt      # a log of ASan, Valgrind, gdb, systemd, glibc or the kernel of Linux
gander crash ./driver.ko dmesg.txt    # a crash of the kernel in a module
gander crash ./a.out core --libraries ./rootfs    # a core dump of Linux
```

It gives the instruction of each call in the log. A core dump has one stack for each thread. The first stack is the crash, and the others say, for example, who freed
the memory. `address` is null for code of other files:
give the file in `module` in the place of `./a.out` to see that code. The log must have the name of the file that you give, or its build ID.
A core dump needs the libraries of the computer that crashed. Without one, the calls end there, and `title` says which file is missing.
