# zig cc -target x86_64-linux-gnu -shared -nostdlib results.s -o results.so
# What the compiler of Go says about its results, because a program of Go has more than 1 MB: func split(n int) (half int, odd bool),
# which is also inlined, and func next(n int) (r int). Ada uses the same flag for a parameter that the function can write.
  .text
split: ret
.Lsplit_end:
next: ret
.Lnext_end:
update: ret
.Lupdate_end:

  .macro abbrev number, tag, children, attributes:vararg
  .uleb128 \number, \tag
  .byte \children
  .uleb128 \attributes
  .uleb128 0, 0
  .endm
  .section .debug_abbrev,"",@progbits
  abbrev 1, 0x11, 1, 0x13, 0x0b                                                 # unit: language
  abbrev 2, 0x24, 0, 0x03, 0x08, 0x3e, 0x0b, 0x0b, 0x0b                         # number: name, encoding, size
  abbrev 3, 0x2e, 1, 0x03, 0x08, 0x20, 0x0b                                     # function without code: name, inline
  abbrev 4, 0x05, 0, 0x03, 0x08, 0x4b, 0x0c, 0x49, 0x13                         # parameter: name, variable, type
  abbrev 5, 0x2e, 1, 0x31, 0x13, 0x11, 0x01, 0x12, 0x07                         # its code: origin, start, size
  abbrev 6, 0x05, 0, 0x31, 0x13                                                 # its parameter: origin
  abbrev 7, 0x2e, 1, 0x03, 0x08, 0x11, 0x01, 0x12, 0x07                         # function: name, start, size
  .byte 0

  .macro parameter name, variable, type
  .uleb128 4
  .asciz "\name"
  .byte \variable
  .long \type
  .endm
  .macro number name, encoding, size
  .uleb128 2
  .asciz "\name"
  .byte \encoding, \size
  .endm
  .macro function name, end
  .uleb128 7
  .asciz "\name"
  .quad \name, \end - \name
  .endm
  .section .debug_info,"",@progbits
.Lgo:
  .long .Lgo_end - .Lgo - 4
  .short 4
  .long 0
  .byte 8
  .uleb128 1
  .byte 0x16                                                                    # Go
.Lint: number int, 5, 8
.Lbool: number bool, 2, 1
.Lsplit:
  .uleb128 3
  .asciz "split"
  .byte 1
.Lsplit_n: parameter n, 0, .Lint - .Lgo
.Lsplit_half: parameter half, 1, .Lint - .Lgo
.Lsplit_odd: parameter odd, 1, .Lbool - .Lgo
  .byte 0
  .uleb128 5
  .long .Lsplit - .Lgo
  .quad split, .Lsplit_end - split
  .uleb128 6
  .long .Lsplit_n - .Lgo
  .uleb128 6
  .long .Lsplit_half - .Lgo
  .uleb128 6
  .long .Lsplit_odd - .Lgo
  .byte 0
  function next, .Lnext_end
  parameter n, 0, .Lint - .Lgo
  parameter r, 1, .Lint - .Lgo
  .byte 0
  .byte 0
.Lgo_end:
.Lada:
  .long .Lada_end - .Lada - 4
  .short 4
  .long 0
  .byte 8
  .uleb128 1
  .byte 0x0d                                                                    # Ada 95
.Linteger: number integer, 5, 4
  function update, .Lupdate_end
  parameter n, 1, .Linteger - .Lada
  .byte 0
  .byte 0
.Lada_end:
