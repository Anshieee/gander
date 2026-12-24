/*
 * prelink gives each library a fixed address, and writes the final addresses in the file. Fedora and CentOS did it.
 * docker run --rm --platform linux/amd64 -v $PWD:/out debian/eol:wheezy sh -c 'apt-get update; apt-get -y --force-yes install prelink gcc libc6-dev; gcc -O1 -s /out/prelinked.c -o /bin/prelinked; prelink /bin/prelinked; cp /bin/prelinked /out/prelinked.so'
 */
#include <stdio.h>
#include <string.h>

size_t (*volatile measure)(const char *) = strlen;

int main(int argc, char **argv) {
  fprintf(stderr, "%zu\n", measure(argv[argc - 1]));
  return 0;
}
