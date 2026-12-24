
/* This goes into gdbstub/user.c of QEMU. A thread that stops talks with the debugger, and the others wait until it goes on. */
static int talk_to_gdb(CPUState *cpu, int sig, const char *reason, void *siginfo, int siginfo_len);

int gdb_handlesig(CPUState *cpu, int sig, const char *reason, void *siginfo, int siginfo_len)
{
    if (!gdbserver_state.init) {
        return sig;
    }
    current_cpu = cpu; /* at the first instruction nothing has set it */
    start_exclusive();
    sig = talk_to_gdb(cpu, sig, reason, siginfo, siginfo_len);
    end_exclusive();
    return sig;
}

