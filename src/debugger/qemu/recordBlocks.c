/*
 * This goes into accel/tcg/user-exec.c of QEMU. It counts how many times each block of code of a file runs, in the folder of
 * GANDER_RECORD that `relay.c` made. All processes add to the same memory, so what they did stays when a signal ends them.
 *   blocks: the number of places that have something, with this head in the first one. Then each block with its file.
 *   files: one line for each file and each process that saw it: its number, its size, the SHA-256 of its start, and its path.
 */
#include "qemu/selfmap.h"

enum { RECORD_PLACES = 1 << 24, RECORD_HEAD = 4096 };

typedef struct { uint64_t file, offset, size, times; } RecordedBlock;
/* What the program has at some addresses. file 0: memory without a file, such as the code that a JIT makes. */
typedef struct { target_ulong start, last; uint64_t file, offset; } RecordedRange;

static RecordedBlock *recorded; /* NULL: nobody wants it */
static GHashTable *recorded_places, *recorded_files;
static GArray *recorded_ranges;

static bool start_recording(void)
{
    static bool is_ready;
    const char *folder = getenv("GANDER_RECORD");

    if (is_ready || !folder) {
        return recorded != NULL;
    }
    is_ready = true;
    g_autofree char *name = g_build_filename(folder, "blocks", NULL);
    int fd = open(name, O_RDWR | O_CLOEXEC);
    void *at = fd < 0 ? MAP_FAILED : mmap(NULL, RECORD_PLACES * sizeof(RecordedBlock), PROT_READ | PROT_WRITE, MAP_SHARED | MAP_NORESERVE, fd, 0);

    if (fd >= 0) {
        close(fd);
    }
    if (at == MAP_FAILED) {
        return false;
    }
    recorded = at;
    recorded_places = g_hash_table_new_full(g_str_hash, g_str_equal, g_free, NULL);
    recorded_files = g_hash_table_new_full(g_int64_hash, g_int64_equal, g_free, NULL);
    recorded_ranges = g_array_new(false, false, sizeof(RecordedRange));
    return true;
}

/* The number of a file is the same in all processes, because it comes from its path. */
static uint64_t record_file(const char *path)
{
    uint64_t number = 14695981039346656037ull;

    for (const char *each = path; *each; each++) {
        number = (number ^ (uint8_t)*each) * 1099511628211ull;
    }
    if (g_hash_table_contains(recorded_files, &number)) {
        return number;
    }
    g_hash_table_add(recorded_files, g_memdup2(&number, sizeof(number)));

    struct stat about = { 0 };
    uint8_t head[RECORD_HEAD];
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    ssize_t size = fd < 0 || fstat(fd, &about) < 0 ? 0 : pread(fd, head, sizeof(head), 0);
    g_autofree char *hash = g_compute_checksum_for_data(G_CHECKSUM_SHA256, head, MAX(size, 0));
    g_autofree char *line = g_strdup_printf("%" PRIx64 " %" PRIu64 " %s %s\n", number, (uint64_t)about.st_size, hash, path);
    g_autofree char *name = g_build_filename(getenv("GANDER_RECORD"), "files", NULL);

    if (fd >= 0) {
        close(fd);
    }
    fd = open(name, O_WRONLY | O_APPEND | O_CLOEXEC);
    if (fd >= 0) {
        size = write(fd, line, strlen(line));
        close(fd);
    }
    return number;
}

static RecordedRange *find_recorded_range(target_ulong pc)
{
    for (int i = 0; i < recorded_ranges->len; i++) {
        RecordedRange *range = &g_array_index(recorded_ranges, RecordedRange, i);

        if (pc >= range->start && pc <= range->last) {
            return range;
        }
    }

    uintptr_t at = (uintptr_t)g2h_untagged(pc);
    IntervalTreeRoot *maps = read_self_maps();
    IntervalTreeNode *node = interval_tree_iter_first(maps, at, at);
    RecordedRange found = { pc, pc, 0, 0 };

    if (node) {
        MapInfo *map = container_of(node, MapInfo, itree);

        found.start = pc - (at - node->start);
        found.last = pc + (node->last - at);
        if (map->path && map->path[0] == '/') {
            found.file = record_file(map->path);
            found.offset = map->offset;
        }
    }
    free_self_maps(maps);
    g_array_append_val(recorded_ranges, found);
    return &g_array_index(recorded_ranges, RecordedRange, recorded_ranges->len - 1);
}

/* The program can have another file at these addresses now. */
static void forget_recorded_ranges(target_ulong start, target_ulong last)
{
    for (int i = recorded ? (int)recorded_ranges->len - 1 : -1; i >= 0; i--) {
        RecordedRange *range = &g_array_index(recorded_ranges, RecordedRange, i);

        if (range->start <= last && range->last >= start) {
            g_array_remove_index_fast(recorded_ranges, i);
        }
    }
}

/* The number to add one to each time that the block runs. NULL: nobody wants it. The caller has the lock of the memory. */
uint64_t *recorded_times(vaddr pc, uint64_t size);
uint64_t *recorded_times(vaddr pc, uint64_t size)
{
    if (!start_recording()) {
        return NULL;
    }
    RecordedRange *range = find_recorded_range(pc);
    if (range->file == 0) {
        return NULL;
    }
    uint64_t offset = range->offset + (pc - range->start);
    g_autofree char *key = g_strdup_printf("%" PRIx64 " %" PRIx64 " %" PRIx64, range->file, offset, size);
    RecordedBlock *block = g_hash_table_lookup(recorded_places, key);

    if (!block) {
        uint64_t place = qatomic_fetch_add(&recorded[0].file, 1) + 1;

        if (place >= RECORD_PLACES) {
            return NULL;
        }
        block = &recorded[place];
        block->offset = offset;
        block->size = size;
        qatomic_store_release(&block->file, range->file);
        g_hash_table_insert(recorded_places, g_steal_pointer(&key), block);
    }
    return &block->times;
}
