// PROTOTYPE. Decodes a whole range in one call and writes fixed-size records,
// so that JavaScript crosses the border once per block and not once per instruction.
#include <capstone/capstone.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  uint32_t offset;
  uint16_t id;      // capstone instruction, 0 = could not decode
  uint8_t size;
  uint8_t kind;     // 1 jump, 2 call, 3 return
  uint64_t target;  // of a direct jump or call, else 0
  uint16_t reads[4], writes[4]; // registers, detail only
} Record; // 32 bytes

static csh handles[2][2]; // [arch][detail]

static csh handle_for(int arm64, int detail) {
  csh *h = &handles[arm64][detail];
  if (!*h) {
    if (cs_open(arm64 ? CS_ARCH_ARM64 : CS_ARCH_X86, arm64 ? CS_MODE_LITTLE_ENDIAN : CS_MODE_64, h)) abort();
    cs_option(*h, CS_OPT_DETAIL, detail ? CS_OPT_ON : CS_OPT_OFF);
  }
  return *h;
}

static void fill_detail(csh h, int arm64, const cs_insn *in, Record *r) {
  cs_regs read, write;
  uint8_t nr = 0, nw = 0;
  for (int i = 0; i < in->detail->groups_count; i++) {
    uint8_t g = in->detail->groups[i];
    if (g == CS_GRP_CALL) r->kind = 2;
    else if (g == CS_GRP_RET) r->kind = 3;
    else if (g == CS_GRP_JUMP && !r->kind) r->kind = 1;
  }
  if (r->kind == 1 || r->kind == 2) {
    if (arm64) {
      const cs_arm64 *a = &in->detail->arm64;
      if (a->op_count && a->operands[a->op_count - 1].type == ARM64_OP_IMM) r->target = a->operands[a->op_count - 1].imm;
    } else if (in->detail->x86.op_count && in->detail->x86.operands[0].type == X86_OP_IMM) r->target = in->detail->x86.operands[0].imm;
  }
  if (cs_regs_access(h, in, read, &nr, write, &nw) == 0) {
    for (int i = 0; i < nr && i < 4; i++) r->reads[i] = read[i];
    for (int i = 0; i < nw && i < 4; i++) r->writes[i] = write[i];
  }
}

// Returns the number of records. Undecodable bytes give a record with id 0.
uint32_t shim_decode(int arm64, int detail, const uint8_t *code, uint32_t length, uint64_t address, Record *out, uint32_t capacity, char *text, uint32_t text_size) {
  csh h = handle_for(arm64, detail);
  cs_insn *in = cs_malloc(h);
  const uint8_t *at = code;
  size_t left = length;
  uint32_t n = 0, used = 0;
  while (left && n < capacity) {
    Record *r = &out[n++];
    memset(r, 0, sizeof *r);
    r->offset = (uint32_t)(at - code);
    const char *mnemonic = "?", *operands = "";
    if (cs_disasm_iter(h, &at, &left, &address, in)) {
      r->id = in->id; r->size = in->size;
      if (detail) fill_detail(h, arm64, in, r);
      mnemonic = in->mnemonic; operands = in->op_str;
    } else {
      uint8_t step = arm64 ? 4 : 1;
      if (left < step) step = left;
      r->size = step; at += step; left -= step; address += step;
    }
    if (text && used + 256 < text_size) {
      size_t a = strlen(mnemonic), b = strlen(operands);
      memcpy(text + used, mnemonic, a); used += a; text[used++] = '\t';
      memcpy(text + used, operands, b); used += b; text[used++] = '\n';
      text[used] = 0;
    }
  }
  cs_free(in, 1);
  return n;
}
