# Builds the program and its libraries. libmissing.so is only there for the linker.
set -e
CC="zig cc -target x86_64-linux-gnu.2.34 -O1 -g -ffile-prefix-map=$PWD=/src -fno-sanitize=all -fPIC -nostdlib"
$CC -shared -Wl,-soname,libgreet.so.1 -Wl,--version-script=greet.map greet.c -o libgreet.so.1
$CC -shared -Wl,-soname,libcount.so count.c libgreet.so.1 -o libcount.so
echo 'int missing(void) { return 0; }' > missing.c
$CC -shared -Wl,-soname,libmissing.so missing.c -o libmissing.so
$CC app.c libgreet.so.1 libcount.so libmissing.so -o app
rm -f missing.c libmissing.so *.o *.lib
