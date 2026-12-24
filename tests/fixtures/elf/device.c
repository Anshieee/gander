/* zig cc -target x86_64-linux-gnu -shared -O1 -s -fno-sanitize=all -fvisibility=hidden -I../headers -DDEVICE_EVENTS=int device.c -o device.so */
// It has no debug information, and the functions of device.h are in another library.
#include "device.h"

#define APART __attribute__((noinline))
static volatile int sink;

APART static void show(struct device *device) { sink = device->id; sink = device->speed; }
APART static void other(int *numbers) { sink = numbers[1]; }

__attribute__((visibility("default"))) void run(const char *path, int *numbers) {
  struct device *device = device_open(path);
  device->speed = device_reset(3);
  show(device);
  other(numbers);
  device_listen(device, 0);
  device_close(device);
}
