
/* This goes at the end of gdbstub/user.c of QEMU. A process also tells the debugger how it ends. Without a turn for that, as oneThread.c
   has for stops, another thread that stops now gets the answer, and the process never ends. */
static bool take_last_turn(void)
{
    if (!gdbserver_state.init || !current_cpu) {
        return false;
    }
    start_exclusive();
    return true;
}

static void leave_last_turn(void)
{
    int fd = gdbserver_user_state.fd;

    if (fd >= 0) {
        gdbserver_user_state.fd = -1; /* nobody else talks after it */
        close(fd);
    }
    end_exclusive();
}

void gdb_exit(int code)
{
    bool has_turn = take_last_turn();

    say_exit(code);
    if (has_turn) {
        leave_last_turn();
    }
}

void gdb_signalled(CPUArchState *env, int sig)
{
    bool has_turn = take_last_turn();

    say_signalled(env, sig);
    if (has_turn) {
        leave_last_turn();
    }
}
