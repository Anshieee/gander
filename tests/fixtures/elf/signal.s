# zig cc -target x86_64-linux-gnu.2.34 -shared -s -nostdlib -Wl,--eh-frame-hdr signal.s -o signal.so
# The end of a signal handler, as in glibc: its unwind record starts in the byte before the code.
  .text
  .globl other
  .type other, @function
other:
  .cfi_startproc
  ret
  .cfi_endproc
  .size other, .-other
  .balign 16
  .byte 0
restore:
  movq $15, %rax
  syscall
end:
  .section .eh_frame, "a", @progbits
shared:
  .long shared_end - shared_id
shared_id:
  .long 0
  .byte 1
  .string "zRS"
  .uleb128 1
  .sleb128 -8
  .uleb128 16
  .uleb128 1
  .byte 0x1b
  .balign 8
shared_end:
  .long record_end - record_id
record_id:
  .long record_id - shared
  .long restore - 1 - .
  .long end - (restore - 1)
  .uleb128 0
  .balign 8
record_end:
