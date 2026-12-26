/*
 * Variables of a file without debug information: only the symbols say how large they are.
 * The bytes of an address such as 0x41416320 are also letters.
 * zig cc -target x86_64-linux-gnu.2.34 -O1 -g0 -fno-builtin -fno-sanitize=all -fno-pie -nostdlib -static -Wl,--image-base=0x41414000 -Wl,-e,write_flag globals.c -o globals
 */
char flag[30];
char *pointer;
unsigned long word;
struct { int id; char name[20]; int parts[60]; } record;

void write_flag(void) { for (int i = 0; i < 20; i++) flag[i] = "01011100010001110000"[i]; }
void write_word(unsigned long value) { word = value; }
void write_pointer(void) { pointer = (char *)(((unsigned long)&record + 0xff) & ~0xffUL) + 0x20; }
void write_record(void) { record.parts[50] = 7; }
