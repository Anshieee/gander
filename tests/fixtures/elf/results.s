# zig cc -target x86_64-linux-gnu -shared -nostdlib results.s -o results.so
# What the compiler of Go says about its results, because a program of Go has more than 1 MB: func split(n int) (half int, odd bool),
# which is also inlined, func next(n int) (r int),
# func scale(x float64, n int) (float64, m int), func name() (s string, ok bool),
# func numbers(last int) [1000]int and func answer() int. Ada uses the same flag for a parameter that the function can write.
  .text
  .intel_syntax noprefix
split:                          # it looks at the end of its stack, as almost all the functions of Go
  cmp rsp, [r14 + 16]
  jbe .Lno_stack
  mov ebx, eax
  and ebx, 1
  sar rax, 1
  ret
.Lno_stack: ud2
.Lsplit_end:
next:                           # it takes its goroutine again, as after a call to assembly
  xor r14d, r14d
  mov r14, fs:[-8]
  cmp rsp, [r14 + 16]
  jbe .Lno_stack
  inc rax
  ret
.Lnext_end:
scale:
  cvtsi2sd xmm1, rax
  mulsd xmm0, xmm1
  inc rax                       # the first result is in xmm0, so this is the first one in a general register
  ret
.Lscale_end:
answer:                         # assembly, with its result on the stack
  mov qword ptr [rsp + 8], 42
  ret
.Lanswer_end:
name:                           # a string has no zero at its end
  lea rax, [rip + .Ltext]
  mov ebx, 5
  mov ecx, 1
  ret
.Ltext: .ascii "helloother"
.Lname_end:
numbers:                        # an array of 1000 numbers is on the stack
  mov [rsp + 8 + 999 * 8], rax
  ret
.Lnumbers_end:
update: ret
.Lupdate_end:
  .att_syntax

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
  abbrev 8, 0x13, 1, 0x03, 0x08, 0x0b, 0x0b                                     # struct: name, size
  abbrev 9, 0x0d, 0, 0x03, 0x08, 0x49, 0x13, 0x38, 0x0b                         # member: name, type, place
  abbrev 10, 0x0f, 0, 0x49, 0x13                                                # pointer: type
  abbrev 11, 0x01, 1, 0x49, 0x13                                                # array: type
  abbrev 12, 0x21, 0, 0x37, 0x05                                                # its count
  .byte 0

  .macro member name, type, place
  .uleb128 9
  .asciz "\name"
  .long \type
  .byte \place
  .endm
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
.Lfloat: number float64, 4, 8
.Lbyte: number uint8, 7, 1
.Lpointer:
  .uleb128 10
  .long .Lbyte - .Lgo
.Lstring:
  .uleb128 8
  .asciz "string"
  .byte 16
  member str, .Lpointer - .Lgo, 0
  member len, .Lint - .Lgo, 8
  .byte 0
.Larray:
  .uleb128 11
  .long .Lint - .Lgo
  .uleb128 12
  .short 1000
  .byte 0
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
  function scale, .Lscale_end
  parameter x, 0, .Lfloat - .Lgo
  parameter n, 0, .Lint - .Lgo
  parameter ~r0, 1, .Lfloat - .Lgo
  parameter m, 1, .Lint - .Lgo
  .byte 0
  function name, .Lname_end
  parameter s, 1, .Lstring - .Lgo
  parameter ok, 1, .Lbool - .Lgo
  .byte 0
  function numbers, .Lnumbers_end
  parameter last, 0, .Lint - .Lgo
  parameter ~r0, 1, .Larray - .Lgo
  .byte 0
  function answer, .Lanswer_end
  parameter ~r0, 1, .Lint - .Lgo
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
