# Assembly without .type: the symbols do not say what they are.
        .text
        .globl  start
start:
        testl   %edi, %edi
        je      inside
        call    helper
inside:
        ret
helper:
        ret

        .data
        .globl  number
number: .quad   1
