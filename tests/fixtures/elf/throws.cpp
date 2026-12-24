/* zig cc -target x86_64-linux-gnu -O1 -g -fomit-frame-pointer -fno-sanitize=all -ffile-prefix-map=$PWD=/src -fPIC -shared -nostdlib++ -nodefaultlibs -Wl,-z,undefs throws.cpp -o throws.so */
#include <netdb.h>

extern "C" void risky(const char *host, long, long, long, long, long, long, long);
extern "C" void report(int);

/* The code after the exception uses a register that had its value before the call. */
extern "C" int catches(struct addrinfo *info, const char *host) {
  int before = info->ai_flags;
  try {
    risky(host, 1, 2, 3, 4, 5, 6, 7);
  } catch (...) {
    report(info->ai_family);
  }
  return before;
}

struct Guard {
  struct addrinfo *info;
  ~Guard() { freeaddrinfo(info); }
};

/* Without `catch`, the exception still runs what destroys `guard`. */
extern "C" void destroys(const char *host) {
  Guard guard{};
  getaddrinfo(host, nullptr, nullptr, &guard.info);
  risky(host, 1, 2, 3, 4, 5, 6, 7);
}
