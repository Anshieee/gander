# On Linux x86-64: builds the program, which crashes in the handler of a crash, and keeps its core dump.
# expected.txt is what gdb says about it. It does the same with `threads`, and threads.json has the registers of its threads.
set -e
gcc -O2 -fomit-frame-pointer -ffile-prefix-map=$PWD=/src -fPIC -shared -nostdlib -fcf-protection=none walk.c -o libwalk.so
gcc -O2 -fomit-frame-pointer -ffile-prefix-map=$PWD=/src -nostdlib -fno-stack-protector -fcf-protection=none program.c -L. -lwalk -Wl,-rpath,'$ORIGIN' -o program
strip libwalk.so program
echo "$PWD/dump" | sudo tee /proc/sys/kernel/core_pattern > /dev/null
ulimit -c unlimited
env -i ./program || true
env -i DEBUGINFOD_URLS= HOME=/ /usr/bin/gdb -q -batch -ex bt ./program dump > expected.txt 2>&1
gzip -9 -c dump > program.core.gz
rm dump

gcc -O1 -ffile-prefix-map=$PWD=/src -fno-stack-protector -fcf-protection=none -pthread threads.c -o threads
env -i ./threads || true
env -i DEBUGINFOD_URLS= HOME=/ /usr/bin/gdb -q -batch -x expected.py ./threads dump > /dev/null 2>&1
gzip -9 -c dump > threads.core.gz
rm dump

# Two files whose code and data are in the same page, as linkers made them before 2018. Only the core dump stays.
echo 'int n = 5; int *p = &n; int walk(int *q) { return *q + *p; }' > small-library.c
echo 'int walk(int *); int main(void) { return walk((int *)0x20); }' > small.c
gcc -O1 -shared -fPIC -Wl,-z,noseparate-code small-library.c -o libsmall.so
gcc -O1 -Wl,-z,noseparate-code small.c -L. -lsmall -Wl,-rpath,'$ORIGIN' -o small
env -i ./small || true
gzip -9 -c dump > small.core.gz
rm dump small small.c libsmall.so small-library.c

# values.txt is what gdb says about the variables of a program with debug information.
gcc -O0 -g -ffile-prefix-map=$PWD=/src -fcf-protection=none values.c -o values
env -i ./values || true
env -i DEBUGINFOD_URLS= HOME=/ /usr/bin/gdb -q -batch -ex 'print name' -ex 'print first' -ex 'print *list' -ex 'print list' -ex 'print text' \
  -ex 'print counts' -ex 'print grid[99][98]' -ex 'print untouched' -ex 'print wrong' ./values dump 2>&1 | grep '^\$' > values.txt
gzip -9 -c dump > values.core.gz
rm dump

# locals-*.txt is what gdb says about the variables of each call, without and with the optimizer.
for level in 0 2; do
  gcc -O$level -g -ffile-prefix-map=$PWD=/src -fcf-protection=none locals.c -o locals-o$level
  env -i ./locals-o$level || true
  env -i DEBUGINFOD_URLS= HOME=/ /usr/bin/gdb -q -batch -ex 'set print elements 4' -ex 'bt -full' ./locals-o$level dump 2>&1 | sed -n '/^#0/,$p' > locals-o$level.txt
  gzip -9 -c dump > locals-o$level.core.gz
  rm dump
done

# state.txt is what gdb says about the variables of a library, and of a call in it.
gcc -O0 -g -ffile-prefix-map=$PWD=/src -fcf-protection=none -fPIC -shared state.c -o libstate.so
gcc -O0 -g -ffile-prefix-map=$PWD=/src -fcf-protection=none -fPIE stateful.c -L. -lstate -Wl,-rpath,'$ORIGIN' -o stateful
env -i ./stateful || true
env -i DEBUGINFOD_URLS= HOME=/ /usr/bin/gdb -q -batch -ex 'print first' -ex 'print last' -ex 'print *last' -ex 'print counts' -ex 'print owner' -ex 'bt -full' \
  ./stateful dump 2>&1 | sed -n '/^\$1/,$p' > state.txt
gzip -9 -c dump > stateful.core.gz
rm dump

# heap.txt and heap-broken.txt are the blocks that the program printed. In the second one it wrote over the end of a block.
gcc -O0 -pthread heap.c -o heap
for name in heap heap-broken; do
  env -i ./heap $([ $name = heap ] || echo x) > $name.txt || true
  gzip -9 -c dump > $name.core.gz
  rm dump
done
rm heap
