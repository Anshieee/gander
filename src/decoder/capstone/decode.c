// The part of gander that runs in WebAssembly, on top of Capstone. It decodes a block of code in
// one call and writes records of a fixed size, which decoder.ts reads.
#include <capstone/capstone.h>
#include <stdlib.h>
#include <string.h>

enum Flow { NEXT, JUMP, CONDITIONAL_JUMP, CALL, RETURN, STOP, INVALID };
enum { HAS_TARGET = 1, HAS_MEMORY = 2 };

typedef struct {
  uint64_t target; // of a direct jump or call
  uint64_t memory; // the fixed address that the instruction reads, writes or computes
  uint32_t offset;
  uint8_t size;
  uint8_t flow;
  uint8_t has;
  uint8_t unused;
} Record;

static csh handle;
static cs_insn *instruction;

static void open(void) {
  if (handle) return;
  if (cs_open(CS_ARCH_X86, CS_MODE_64, &handle)) abort();
  cs_option(handle, CS_OPT_DETAIL, CS_OPT_ON);
  instruction = cs_malloc(handle);
}

static enum Flow flow_of(const cs_insn *in) {
  switch (in->id) {
    case X86_INS_JMP: case X86_INS_LJMP: return JUMP;
    case X86_INS_CALL: case X86_INS_LCALL: return CALL;
    case X86_INS_UD0: case X86_INS_UD1: case X86_INS_UD2: case X86_INS_HLT: case X86_INS_INT3: return STOP;
  }
  for (int i = 0; i < in->detail->groups_count; i++) {
    uint8_t group = in->detail->groups[i];
    if (group == CS_GRP_RET || group == CS_GRP_IRET) return RETURN;
    if (group == CS_GRP_JUMP) return CONDITIONAL_JUMP;
  }
  return NEXT;
}

static void describe(const cs_insn *in, Record *r) {
  const cs_x86 *x86 = &in->detail->x86;
  r->flow = flow_of(in);
  for (int i = 0; i < x86->op_count; i++) {
    const cs_x86_op *op = &x86->operands[i];
    if (op->type == X86_OP_IMM && (r->flow == JUMP || r->flow == CONDITIONAL_JUMP || r->flow == CALL)) {
      r->target = op->imm;
      r->has |= HAS_TARGET;
    }
    // An address with a segment, such as fs:0x28, belongs to the thread and not to the image.
    if (op->type == X86_OP_MEM && op->mem.segment == X86_REG_INVALID && op->mem.index == X86_REG_INVALID &&
        (op->mem.base == X86_REG_RIP || op->mem.base == X86_REG_INVALID)) {
      r->memory = op->mem.disp + (op->mem.base == X86_REG_RIP ? in->address + in->size : 0);
      r->has |= HAS_MEMORY;
    }
  }
}

// Decodes until the code cannot continue at the next instruction, or `out` is full.
uint32_t decode_block(const uint8_t *code, uint32_t length, uint64_t address, Record *out, uint32_t capacity) {
  open();
  const uint8_t *at = code;
  size_t left = length;
  uint32_t count = 0;
  while (left && count < capacity) {
    Record *r = &out[count++];
    memset(r, 0, sizeof *r);
    r->offset = (uint32_t)(at - code);
    if (!cs_disasm_iter(handle, &at, &left, &address, instruction)) {
      r->flow = INVALID;
      break;
    }
    r->size = instruction->size;
    describe(instruction, r);
    if (r->flow == JUMP || r->flow == RETURN || r->flow == STOP) break;
  }
  return count;
}

// Writes the name and the operands of one instruction, each with a zero byte at the end.
void format(const uint8_t *code, uint32_t length, uint64_t address, char *out) {
  open();
  size_t left = length;
  out[0] = out[1] = 0;
  if (!cs_disasm_iter(handle, &code, &left, &address, instruction)) return;
  strcpy(out, instruction->mnemonic);
  strcpy(out + strlen(out) + 1, instruction->op_str);
}
