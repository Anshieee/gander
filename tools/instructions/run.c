// Runs each case of cases.bin on this processor, and writes one line for each: a hash of the result, or why it stopped.
// gcc -O1 -masm=intel -static -no-pie -fno-pie run.c -o run && ./run cases.bin > results.txt
#define _GNU_SOURCE
#include <setjmp.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>

#define DATA_SIZE 0x2000

struct test {
    uint8_t code[48];
    uint64_t size, registers[16], flags;
    uint8_t vectors[512];
} test;

struct result {
    uint64_t registers[16], flags;
    uint8_t vectors[512], data[DATA_SIZE];
} result;

uint64_t own_stack, target;
uint32_t control = 0x1f80;
void go(void), done(void);

#define ALL(X) X(0) X(1) X(2) X(3) X(4) X(5) X(6) X(7) X(8) X(9) X(10) X(11) X(12) X(13) X(14) X(15)
#define LOAD(i) "vmovups xmm" #i ", [test+192+16*" #i "]\n vinsertf128 ymm" #i ", ymm" #i ", [test+448+16*" #i "], 1\n"
#define STORE(i) "vmovups [result+136+16*" #i "], xmm" #i "\n vextractf128 [result+392+16*" #i "], ymm" #i ", 1\n"
#define REGISTERS(X) \
    X(rax, 0) X(rcx, 1) X(rdx, 2) X(rbx, 3) X(rsp, 4) X(rbp, 5) X(rsi, 6) X(rdi, 7) \
    X(r8, 8) X(r9, 9) X(r10, 10) X(r11, 11) X(r12, 12) X(r13, 13) X(r14, 14) X(r15, 15)
#define SET(name, i) "mov " #name ", [test+56+8*" #i "]\n"
#define GET(name, i) "mov [result+8*" #i "], " #name "\n"

__asm__(
    ".text\n go:\n push rbx\n push rbp\n push r12\n push r13\n push r14\n push r15\n mov [own_stack], rsp\n ldmxcsr [control]\n"
    "push qword ptr [test+184]\n popfq\n" ALL(LOAD) REGISTERS(SET) "jmp [target]\n"
    "done:\n" REGISTERS(GET) "mov rsp, [own_stack]\n pushfq\n pop qword ptr [result+128]\n cld\n" ALL(STORE)
    "pop r15\n pop r14\n pop r13\n pop r12\n pop rbp\n pop rbx\n ret\n");

static sigjmp_buf before;
static void stop(int signal) { siglongjmp(before, signal); }

int main(int count, char **arguments) {
    static uint8_t data[DATA_SIZE], stack[0x10000];
    uint8_t *place = mmap((void *)0x10000000, DATA_SIZE, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_FIXED, -1, 0);
    uint8_t *code = mmap((void *)0x20000000, 0x1000, PROT_READ | PROT_WRITE | PROT_EXEC, MAP_PRIVATE | MAP_ANONYMOUS | MAP_FIXED, -1, 0);
    FILE *cases = fopen(arguments[1], "rb");
    if (!cases || fread(data, DATA_SIZE, 1, cases) != 1) return 1;
    sigaltstack(&(stack_t){.ss_sp = stack, .ss_size = sizeof stack}, 0);
    int signals[] = {SIGSEGV, SIGILL, SIGFPE, SIGBUS, SIGTRAP};
    for (int i = 0; i < 5; i++) sigaction(signals[i], &(struct sigaction){.sa_handler = stop, .sa_flags = SA_ONSTACK | SA_NODEFER}, 0);
    while (fread(&test, sizeof test, 1, cases) == 1) {
        memcpy(place, data, DATA_SIZE);
        memcpy(code, test.code, test.size);
        void *end = done;
        memcpy(code + test.size, "\xff\x25\0\0\0\0", 6); // jmp [rip]
        memcpy(code + test.size + 6, &end, 8);
        target = (uint64_t)code;
        int signal = sigsetjmp(before, 1);
        if (signal) {
            __asm__("cld\n fninit");
            puts(signal == SIGFPE ? "division" : signal == SIGILL ? "notInstruction" : "badAccess");
            continue;
        }
        go();
        result.flags &= 0xcc5;
        memcpy(result.data, place, DATA_SIZE);
        uint64_t hash = 0xcbf29ce484222325;
        for (size_t i = 0; i < sizeof result / 8; i++) hash = (hash ^ ((uint64_t *)&result)[i]) * 0x100000001b3;
        printf("%016lx\n", hash);
    }
}
