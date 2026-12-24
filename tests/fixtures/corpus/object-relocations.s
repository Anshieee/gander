# The relocations of an object that compilers write rarely, one of each. lld gives the same bytes.
        .text
        .globl  start
        .type   start, @function
start:
        leaq    thread@TLSLD(%rip), %rdi
        call    __tls_get_addr@PLT
        leaq    thread@DTPOFF(%rax), %rax
        movq    %fs:0, %rcx
        leaq    thread@TPOFF(%rcx), %rcx
        call    *other@GOTPCREL(%rip)
        movw    $small, %dx
        movb    $small, %dl
        movl    $start@SIZE, %esi
        movabsq $start@SIZE, %rsi
        ret
        .size   start, .-start

        .section .rodata, "a"
        .long   start - .
        .quad   start - .
        .word   near - .
        .byte   near - .

        .section .rodata.near, "a"
near:   .byte   1

        .data
        .quad   start
        .comm   common, 8, 8

        .section .tdata, "awT", @progbits
        .quad   1
thread: .quad   2

        .weak   small
        .set    small, 0x12
