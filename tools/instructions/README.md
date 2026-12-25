# Instructions

`instructions.txt` has about 2,000 instructions, one of each kind that real programs of Debian use.
Each line has the bytes, the register with the address of the operand in memory, what a real processor
gave in each run, and the text. The result is a hash of all the registers, the flags and 8 KB of memory:

```
c5d9fee4	-	7325be5157bde18c 59ab2910c79005a7	vpaddd xmm4, xmm4, xmm4
```

`bun test tools/instructions` runs them all in the emulator, in about 3 seconds.
Before `src/emulator/icicle/src/x86`, about 13% of the runs of a larger list were wrong or stopped the emulator.

## Add an instruction

Add its line with `- -` in the place of the results. Then get the results on a Linux with a processor that has AVX2:

```
bun tools/instructions/main.ts write cases.bin
gcc -O1 -masm=intel -static -no-pie -fno-pie run.c -o run && ./run cases.bin > results.txt    # on that Linux
bun tools/instructions/main.ts compare results.txt
```

`compare` writes the results in the list, and prints each instruction where the emulator gives another one.
Some may be different for a good reason: Intel leaves some flags undefined, for example OF after a shift by 3.
Those instructions are not in the list.

## What the list does not have

- AF. The descriptions of Ghidra do not have it, and only the decimal instructions of 32 bits read it.
- `rcpps` and `rsqrtps` with inputs that are not exact. Each model of processor gives other bits.
- `fsin`, `fcos`, `fptan`, `fpatan`, `fyl2x` and `f2xm1`. The emulator does them with 64 bits.
- An instruction that wants an address that is a multiple of 16, such as `movaps`, at another address. It does not fail in the emulator.
- AVX-512, and the instructions that ask the system for something.
