
/* This goes into gdbstub/user.c of QEMU. A thread that stops talks with the debugger, and the others wait until it goes on. */
static int talk_to_gdb(CPUState *cpu, int sig, const char *reason, void *siginfo, int siginfo_len);

int gdb_handlesig(CPUState *cpu, int sig, const char *reason, void *siginfo, int siginfo_len)
{
    if (!gdbserver_state.init) {
        return sig;
    }
    current_cpu = cpu; /* at the first instruction nothing has set it */
    start_exclusive();
    int answer = talk_to_gdb(cpu, sig, reason, siginfo, siginfo_len);
    end_exclusive();
    return answer == -1 ? sig : answer; /* gdb has no number for some signals, and then it gives back the same one */
}
