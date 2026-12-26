// Reads a session of framed messages from stdin. A hidden message prints a token, but only in the right state.
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#ifndef SEED
#define SEED 0x5a17c3e9u
#endif
#define KEY(i) ((uint8_t)((SEED >> ((i) % 4 * 8)) * 31 + (i) * 73 + 11))
#define POLYNOMIAL ((uint16_t)(0x8005 ^ (SEED & 0x0ff0)))

enum { HELLO = 1, AUTH, OPEN, DATA, CLOSE, ROUTE, SERVICE = 0x5e };
enum { NEW, GREETED, TRUSTED };

struct channel { uint8_t is_open, turn; uint16_t credit; uint32_t sum; };
struct session {
  uint8_t state, sequence;
  uint32_t nonce, mix;
  struct channel channels[8];
  int8_t route[8];
};

static uint16_t checksum(const uint8_t *bytes, size_t count) {
  uint16_t value = (uint16_t)SEED;
  while (count--) {
    value ^= (uint16_t)(*bytes++ << 8);
    for (int bit = 0; bit < 8; bit++) value = value & 0x8000 ? value << 1 ^ POLYNOMIAL : value << 1;
  }
  return value;
}

static uint32_t mixed(uint32_t value, const uint8_t *bytes, size_t count) {
  for (size_t i = 0; i < count; i++) {
    value ^= (uint32_t)bytes[i] + KEY(i & 15);
    value = (value << 11 | value >> 21) * 0x9e3779b1u;
    value ^= value >> 15;
  }
  return value;
}

static uint32_t word(const uint8_t *bytes) { return bytes[0] | bytes[1] << 8 | bytes[2] << 16 | (uint32_t)bytes[3] << 24; }

static const char *hello(struct session *s, const uint8_t *body, size_t size) {
  if (s->state != NEW || size < 5 || body[0] != 3) return "bad hello";
  s->nonce = mixed(SEED, body + 1, size - 1);
  s->mix = s->nonce;
  s->state = GREETED;
  return "hello";
}

static const char *auth(struct session *s, const uint8_t *body, size_t size) {
  if (s->state != GREETED || size < 8) return "bad auth";
  uint32_t want = mixed(s->nonce ^ 0xa5a5a5a5u, body + 4, size - 4);
  if (word(body) != want) return "denied";
  s->state = TRUSTED;
  s->mix ^= want;
  return "trusted";
}

static const char *open_channel(struct session *s, const uint8_t *body, size_t size) {
  if (s->state != TRUSTED || size != 3 || body[0] > 7) return "bad open";
  struct channel *c = &s->channels[body[0]];
  if (c->is_open) return "busy";
  *c = (struct channel){ .is_open = 1, .turn = body[1] & 1, .credit = (uint16_t)(body[2] * 4) };
  return "open";
}

static const char *data(struct session *s, const uint8_t *body, size_t size) {
  if (s->state != TRUSTED || size < 2) return "bad data";
  int at = body[0] & 7;
  for (int hops = 0; s->route[at] >= 0; at = s->route[at]) if (++hops > 7) return "loop";
  struct channel *c = &s->channels[at];
  if (!c->is_open || c->credit < size - 1) return "no credit";
  if ((s->sequence & 1) != c->turn) return "not your turn";
  c->credit -= (uint16_t)(size - 1);
  c->turn ^= 1;
  c->sum = mixed(c->sum ^ (uint32_t)at, body + 1, size - 1);
  return "stored";
}

static const char *route(struct session *s, const uint8_t *body, size_t size) {
  if (s->state != TRUSTED || size != 2 || body[0] > 7 || body[1] > 7) return "bad route";
  if (!s->channels[body[1]].is_open) return "no channel";
  s->route[body[0]] = (int8_t)body[1];
  return "routed";
}

static const char *service(struct session *s, const uint8_t *body, size_t size) {
  int open = 0, spent = 0, hops = 0;
  for (int i = 0; i < 8; i++) {
    open += s->channels[i].is_open;
    spent += s->channels[i].is_open && !s->channels[i].credit && s->channels[i].sum;
  }
  for (int at = 0; s->route[at] >= 0 && hops < 8; at = s->route[at]) hops++;
  if (s->state != TRUSTED || size != 4 || open != 3 || spent != 2 || hops != 3) return "unknown message";
  if (word(body) != (s->channels[(SEED >> 5) & 7].sum ^ s->mix)) return "unknown message";
  printf("unlocked %08x%08x\n", s->mix * 2654435761u ^ SEED, checksum(body, size) * 40503u ^ SEED >> 3);
  return "service";
}

int main(void) {
  struct session s = {0};
  uint8_t frame[260];
  memset(s.route, -1, sizeof s.route);
  while (fread(frame, 1, 3, stdin) == 3) { // the type, the sequence and the size
    size_t size = frame[2];
    if (fread(frame + 3, 1, size + 2, stdin) != size + 2) { puts("short message"); return 1; }
    if (checksum(frame, size + 3) != (frame[size + 3] | frame[size + 4] << 8)) { puts("bad checksum"); return 1; }
    if (frame[1] != s.sequence) { puts("bad sequence"); return 1; }
    const uint8_t *body = frame + 3;
    const char *said = "unknown message";
    switch (frame[0]) {
      case HELLO: said = hello(&s, body, size); break;
      case AUTH: said = auth(&s, body, size); break;
      case OPEN: said = open_channel(&s, body, size); break;
      case DATA: said = data(&s, body, size); break;
      case ROUTE: said = route(&s, body, size); break;
      case CLOSE: puts("bye"); return 0;
      case SERVICE: said = service(&s, body, size); break;
    }
    puts(said);
    s.sequence = (uint8_t)(s.sequence * 5 + 3);
  }
  return 0;
}
