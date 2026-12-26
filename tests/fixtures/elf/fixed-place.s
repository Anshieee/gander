# Two versions of a program that never moves in memory, so an address is a plain number in its code.
#   mk() { clang --target=x86_64-linux-gnu -c $2 -o place.o fixed-place.s && ld.lld -static -s -z separate-code -o $1 place.o; rm place.o; }
#   mk fixed-place-old; mk fixed-place-new -Wa,-defsym,NEW=1
.intel_syntax noprefix
.globl _start
_start:
  mov ebx, 41
  mov edi, 3
  call work
  mov eax, 60
  xor edi, edi
  syscall
  hlt
work:
  push rbx
  mov ebx, edi
  imul eax, ebx, 77
  lea ecx, [rax + 55]
  xor ecx, 99
  mov rax, offset end
  cmp rax, offset end
  je 1f
  add ecx, 1234
.ifdef NEW
  cmp ebx, 0x30
  jg 1f
  add ecx, 4321
  cmp ebx, 0x30
  jle 1f
.endif
  imul ecx, ecx, 13
1: lea eax, [rcx + rbx + 88]
  pop rbx
  ret
.data
  .quad 0x1122334455667788
.ifdef NEW
  .quad 5, 6, 7
.endif
end:
  .quad 0x99aabbccddeeff00
