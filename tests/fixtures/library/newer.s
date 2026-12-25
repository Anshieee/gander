# A function with an instruction that the decoder does not know (vpmadd52luq of AVX-IFMA).
# zig cc -target x86_64-linux-gnu -c newer.s -o newer.o
    .text
    .globl newer
    .type newer, @function
newer:
    .byte 0xc4, 0xe2, 0xf5, 0xb4, 0x1e
    cmpb $5, value(%rip)
    ret
    .size newer, .-newer
    .data
    .byte 0
    .type value, @object
value:
    .byte 1
    .size value, .-value
