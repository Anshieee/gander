# Follow a call into a library

```sh
gander libraries ./a.out --libraries ./rootfs    # which files are its libraries
gander links ./a.out --libraries ./rootfs        # the file and the address of each import
gander function ./rootfs/lib/libfoo.so 0x1410    # and then read it there
```

`--libraries` is a folder, such as the root of a firmware image, or one library. The folder of the file is searched without
it. gander never uses the libraries of this computer unless you give their folder. `ambiguous` means that different files
have the name: give the right one with one more `--libraries`.
