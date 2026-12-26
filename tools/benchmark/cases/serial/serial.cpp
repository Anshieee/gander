// Accepts a serial for each name. Usage: serial <name> <serial>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

#ifndef SEED
#define SEED 0x5a17c3e9u
#endif

struct Step {
  virtual ~Step() = default;
  virtual uint64_t apply(uint64_t value, uint32_t round) const = 0;
};

struct Rotate final : Step {
  explicit Rotate(unsigned by) : by(by % 63 + 1) {}
  uint64_t apply(uint64_t value, uint32_t round) const override {
    unsigned bits = (by + round) % 63 + 1;
    return value << bits | value >> (64 - bits);
  }
  unsigned by;
};

struct Multiply final : Step {
  explicit Multiply(uint64_t factor) : factor(factor | 1) {}
  uint64_t apply(uint64_t value, uint32_t round) const override { return value * (factor + 2 * round) + round; }
  uint64_t factor;
};

struct Fold final : Step {
  explicit Fold(unsigned by) : by(by % 29 + 17) {}
  uint64_t apply(uint64_t value, uint32_t) const override { return value ^ value >> by; }
  unsigned by;
};

struct Swap final : Step {
  uint64_t apply(uint64_t value, uint32_t round) const override {
    for (int i = 0; i < 3; i++) {
      uint32_t low = (uint32_t)value, high = (uint32_t)(value >> 32);
      high ^= (low * 0x85ebca6bu + (uint32_t)i) ^ (low >> 7) ^ round;
      value = (uint64_t)low << 32 | high;
    }
    return value;
  }
};

struct Table final : Step {
  explicit Table(uint32_t seed) {
    for (int i = 0; i < 256; i++) letters[i] = (uint8_t)i;
    for (int i = 255; i > 0; i--) {
      seed = seed * 1664525 + 1013904223;
      std::swap(letters[i], letters[(seed >> 16) % (unsigned)(i + 1)]);
    }
  }
  uint64_t apply(uint64_t value, uint32_t) const override {
    uint64_t out = 0;
    for (int i = 0; i < 8; i++) out |= (uint64_t)letters[value >> (8 * i) & 255] << (8 * ((i * 3 + 1) % 8));
    return out;
  }
  uint8_t letters[256];
};

static uint64_t hashOf(const std::string &name) {
  uint64_t hash = 0xcbf29ce484222325u ^ SEED;
  for (unsigned char letter : name) hash = (hash ^ letter) * 0x100000001b3u;
  return hash ^ hash >> 29;
}

static std::vector<std::unique_ptr<Step>> stepsFor(uint64_t hash) {
  std::vector<std::unique_ptr<Step>> steps;
  for (int i = 0; i < 7; i++, hash = hash * 6364136223846793005u + 1442695040888963407u) {
    uint32_t part = (uint32_t)(hash >> 33);
    switch (part % 5) {
      case 0: steps.push_back(std::make_unique<Rotate>(part >> 3)); break;
      case 1: steps.push_back(std::make_unique<Multiply>(hash)); break;
      case 2: steps.push_back(std::make_unique<Fold>(part >> 4)); break;
      case 3: steps.push_back(std::make_unique<Swap>()); break;
      default: steps.push_back(std::make_unique<Table>(part)); break;
    }
  }
  return steps;
}

static bool read(const char *text, uint64_t &value) {
  static const char alphabet[] = "7QWERTY8UPASDFGH9JKLZXC2VBNM3456"; // 32 letters
  int groups = 0;
  unsigned check = 0;
  value = 0;
  if (strlen(text) != 16 || text[7] != '-') return false;
  for (int i = 0; i < 16; i++) {
    if (i == 7) continue;
    const char *at = strchr(alphabet, text[i]);
    if (!at || !*at) return false;
    unsigned digit = (unsigned)(at - alphabet);
    if (groups < 13) value = value << 5 | digit;
    else check = check << 5 | digit;
    groups++;
  }
  return check == ((value ^ value >> 23 ^ value >> 41) * 0x2f1u & 1023);
}

int main(int count, char **arguments) {
  if (count != 3 || strlen(arguments[1]) < 4) { puts("usage: serial <name> <serial>"); return 2; }
  uint64_t hash = hashOf(arguments[1]), value;
  if (!read(arguments[2], value)) { puts("not a serial"); return 1; }
  uint32_t round = 0;
  for (const auto &step : stepsFor(hash)) value = step->apply(value, round++);
  bool right = value == (hash * 0xff51afd7ed558ccdu ^ SEED);
  puts(right ? "registered" : "wrong serial");
  return !right;
}
