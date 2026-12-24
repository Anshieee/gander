# Instructions about the stack that compilers almost never write.
.globl rare
.type rare, @function
rare:
  .cfi_startproc
  nop
  .cfi_same_value %rbx
  nop
  .cfi_val_offset %r12, -16
  nop
  .cfi_register %r13, %r14
  nop
  .cfi_undefined %r15
  nop
  .cfi_escape 0x15, 0x03, 0x02      # val_offset_sf rbx, 2
  nop
  .cfi_escape 0x11, 0x0c, 0x02      # offset_extended_sf r12, 2
  nop
  .cfi_escape 0x06, 0x03            # restore_extended rbx
  nop
  .cfi_escape 0x12, 0x07, 0x7f      # def_cfa_sf rsp, -1
  nop
  .cfi_escape 0x13, 0x7e            # def_cfa_offset_sf -2
  nop
  .cfi_escape 0x2e, 0x10            # GNU_args_size 16
  ret
  .cfi_endproc
.size rare, . - rare
