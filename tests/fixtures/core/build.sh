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
