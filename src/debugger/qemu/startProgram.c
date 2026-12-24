
/*
 * This goes into linux-user/syscall.c of QEMU, which gives `exec` to the system. The system cannot run a program for another
 * processor, or runs it without the debugger. Here QEMU starts itself again with the new program and the same connection.
 */
extern const char *interp_prefix;

enum { MAX_SCRIPTS = 5, HEAD_SIZE = 256 };

static bool is_for_this_qemu(const uint8_t *head)
{
    return memcmp(head, "\x7f" "ELF\x02\x01", 6) == 0 && lduw_le_p(head + 18) == EM_X86_64;
}

/* Puts the program of a line such as `#!/bin/sh -e` before the arguments of the script. false: it names none. */
static bool add_interpreter(char *line, const char *script, GPtrArray *args)
{
    line[strcspn(line, "\n")] = '\0';
    char *program = line + strspn(line, " \t");
    char *more = program + strcspn(program, " \t");

    if (*program == '\0') {
        return false;
    }
    if (*more != '\0') {
        *more++ = '\0';
        more = g_strstrip(more); /* all of it is one argument */
    }
    if (args->len > 0) {
        g_ptr_array_remove_index(args, 0);
    }
    g_ptr_array_insert(args, 0, g_strdup(script));
    if (*more != '\0') {
        g_ptr_array_insert(args, 0, g_strdup(more));
    }
    g_ptr_array_insert(args, 0, g_strdup(program));
    return true;
}

/* Finds what QEMU has to run for a file, which can be a script. The answer is its name for the program, or NULL when the system has to do it. */
static char *find_program(const char *file, GPtrArray *args, int *fd)
{
    g_autofree char *name = g_strdup(file);

    for (int i = 0; i < MAX_SCRIPTS; i++) {
        char head[HEAD_SIZE + 1] = { 0 };

        *fd = open(path(name), O_RDONLY | O_CLOEXEC);
        if (*fd < 0 || access(path(name), X_OK) < 0 || pread(*fd, head, HEAD_SIZE, 0) < 0) {
            break;
        }
        if (is_for_this_qemu((uint8_t *)head)) {
            return g_steal_pointer(&name);
        }
        close(*fd);
        *fd = -1;
        if (head[0] != '#' || head[1] != '!' || !add_interpreter(head + 2, name, args)) {
            break;
        }
        g_free(name);
        name = g_strdup(g_ptr_array_index(args, 0));
    }
    if (*fd >= 0) {
        close(*fd);
    }
    return NULL;
}

static int start_again(const char *name, int fd, GPtrArray *args, char **envp)
{
    g_autoptr(GPtrArray) words = g_ptr_array_new_with_free_func(g_free);
    g_autofree char *processes = g_strdup_printf("GANDER_PROCESSES=%s", getenv("GANDER_PROCESSES") ?: "");
    g_autofree char *record = getenv("GANDER_RECORD") ? g_strdup_printf("GANDER_RECORD=%s", getenv("GANDER_RECORD")) : NULL;
    char *own_env[] = { processes, record, NULL };
    int debugger = gdb_descriptor(), ret, error;
    /* The file can be only in a descriptor, which the program can have opened to be closed now. */
    bool is_descriptor = strstr(name, "/fd/") != NULL;
    const char *start[] = { "qemu-x86_64", "-L", interp_prefix, "-seed", "1", "-U", "GANDER_PROCESSES", "-U", "GANDER_RECORD", "-0", args->len > 0 ? g_ptr_array_index(args, 0) : "" };

    for (int i = 0; i < ARRAY_SIZE(start); i++) {
        g_ptr_array_add(words, g_strdup(start[i]));
    }
    if (debugger >= 0) {
        g_ptr_array_add(words, g_strdup("-g"));
        g_ptr_array_add(words, g_strdup_printf("descriptor:%d:%s", debugger, name));
        fcntl(debugger, F_SETFD, 0);
    }
    /* As arguments, because LD_LIBRARY_PATH of the program is not for QEMU. The last one that QEMU gets is the first one. */
    for (int i = g_strv_length(envp) - 1; i >= 0; i--) {
        if (strchr(envp[i], '=')) {
            g_ptr_array_add(words, g_strdup("-E"));
            g_ptr_array_add(words, g_strdup(envp[i]));
        }
    }
    if (is_descriptor) {
        fcntl(fd, F_SETFD, 0);
    }
    g_ptr_array_add(words, is_descriptor ? g_strdup_printf("/proc/self/fd/%d", fd) : g_strdup(path(name)));
    for (int i = 1; i < args->len; i++) {
        g_ptr_array_add(words, g_strdup(g_ptr_array_index(args, i)));
    }
    g_ptr_array_add(words, NULL);
    ret = safe_execve("/proc/self/exe", (char **)words->pdata, own_env);
    error = errno;
    if (debugger >= 0) {
        fcntl(debugger, F_SETFD, FD_CLOEXEC);
    }
    errno = error;
    return ret;
}

static int start_program(int folder, const char *file, char **argp, char **envp, int flags, bool is_execveat)
{
    g_autoptr(GPtrArray) args = g_ptr_array_new_with_free_func(g_free);
    g_autofree char *full = NULL, *name = NULL;
    int fd = -1, ret, error;
    char link;

    if ((flags & ~(AT_EMPTY_PATH | AT_SYMLINK_NOFOLLOW)) || ((flags & AT_SYMLINK_NOFOLLOW) && readlinkat(folder, file, &link, 1) >= 0)) {
        return safe_execveat(folder, file, argp, envp, flags); /* the system says what is wrong */
    }
    for (char **each = argp; *each; each++) {
        g_ptr_array_add(args, g_strdup(*each));
    }
    if (is_execveat && file[0] == '\0' && (flags & AT_EMPTY_PATH)) {
        full = g_strdup_printf("/proc/self/fd/%d", folder);
    } else if (is_execveat && file[0] != '/' && folder != AT_FDCWD) {
        full = g_strdup_printf("/proc/self/fd/%d/%s", folder, file);
    }
    name = find_program(full ?: file, args, &fd);
    if (!name) {
        return is_execveat ? safe_execveat(folder, file, argp, envp, flags) : safe_execve(file, argp, envp);
    }
    ret = start_again(name, fd, args, envp);
    error = errno;
    close(fd);
    errno = error;
    return ret;
}
