.globl f
f:
  movabsq $g, %rax
  ret
.data
g:
  .quad g
