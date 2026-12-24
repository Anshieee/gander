#include <stdint.h>
#include <stdio.h> // macros write some of its names
#include "parts.h"

#ifndef DEVICE_EVENTS
#error define DEVICE_EVENTS as the type of an event
#endif

struct device { uint32_t id; struct device_name name; int speed; };
typedef void (*on_event)(struct device *device, DEVICE_EVENTS event);

struct device *device_open(const char *path);
int device_listen(struct device *device, on_event call, ...);
// A macro with the name of a function, and one that breaks the name of a parameter.
#define device_close(device) (device_close)(device)
void (device_close)(struct device *device);
int device_reset(int broken);
#define broken 1 +
int device_show(struct device *device);
