# Code that has addresses which the loader writes, as a library that was not built with -fPIC. In the file they are zeros.
# zig cc -target x86_64-linux-gnu.2.34 -c loader-writes.s -o loader-writes.o
# ld.lld -shared -z notext loader-writes.o -o loader-writes.so
  .text
  .globl give_target, take_outside, target
  .type give_target, @function
give_target:
  movabsq $target_hidden, %rax
  ret
  .size give_target, . - give_target
  .type take_outside, @function
take_outside:
  movabsq $outside, %rax
  ret
  .size take_outside, . - take_outside
  .p2align 4
  .type target, @function
target:
target_hidden:
  movl $1, %eax
  ret
  .size target, . - target
