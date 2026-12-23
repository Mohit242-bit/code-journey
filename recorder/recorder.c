// recorder.c: writes down one run of a program.
//
// The compiler (clang) puts a call to us before every read and write of memory (-fsanitize-coverage=trace-loads,trace-stores),
// at the start of every small block of code (trace-pc-guard), and around every function (-finstrument-functions).
// Each call becomes one event of 24 bytes in a file that is mapped into memory. So the recording survives a crash.
//
// The file is a ring: when it is full, the oldest events are overwritten.
//
// Settings (environment variables):
//   CJ_FILE     where to write. Without it nothing is recorded. The file must not exist yet: the first program that
//               creates it owns it. So a recorded program that starts another recorded program does not destroy the recording.
//   CJ_EVENTS   how many events to keep (default 4194304)
//   CJ_FIRST=1  keep the beginning of the run instead of the end (needed to compare two runs)
//
// Three files are written: CJ_FILE (events), CJ_FILE.data (texts and copied memory),
// CJ_FILE.writers (who wrote a value long ago, before the oldest event that is left).
#define _GNU_SOURCE
#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

#define MAGIC 0x324a43            // "CJ2"
#define HEADER_BYTES 4096
#define MAX_COPY 65536            // longer copies are cut
#define PC ((uint64_t)__builtin_return_address(0))

enum Kind { LOAD = 1, STORE, BLOCK, ENTER, LEAVE, ALLOC, FREE, PRINT, COPY, FROM, WAIT };

typedef struct { uint64_t head, addr, value; } Event;          // head = code address:48 | kind:4 | log2(size):3 | thread:9
typedef struct { uint64_t magic, capacity, next, base, threads, touched, asked, first; } Header;
// touched: the program changed something outside, for example a file.  asked: it read from its standard input.  first: the beginning is kept, not the end
typedef struct { uint64_t when, head; } Writer;                // the last write to one place in memory

extern char __executable_start;
extern void __sanitizer_set_death_callback(void (*)(void)) __attribute__((weak));
extern size_t __sanitizer_get_allocated_size(const volatile void *) __attribute__((weak));

static Header *header;
static Event *events;
static uint64_t mask;
static Writer *writers;
static int data_file = -1;
static uint64_t data_length;
static int off, keep_first;
static char writers_path[4096];

static __thread int thread = -1;
static __thread Event *unfinished;                             // a write that is reported but not done yet
static __thread int unfinished_size;
static __thread uint64_t last_pc;
static __thread int busy;                                      // we are inside our own code: do not record it

// ---------------------------------------------------------------- start

static void stop_in_child(void) { off = 1; }                   // after fork(), the copy must not write into our file

static void start(void) {
    if (header || off || busy) return;
    busy = 1;
    const char *path = getenv("CJ_FILE"), *count = getenv("CJ_EVENTS");
    int file = path ? open(path, O_RDWR | O_CREAT | O_EXCL, 0600) : -1;
    uint64_t capacity = 1;
    while (capacity < (count ? strtoull(count, 0, 10) : 1u << 22)) capacity *= 2;
    size_t bytes = HEADER_BYTES + capacity * sizeof(Event);
    if (file < 0 || ftruncate(file, bytes)) { off = 1; busy = 0; return; }
    Header *h = mmap(0, bytes, PROT_READ | PROT_WRITE, MAP_SHARED, file, 0);
    close(file);
    if (h == MAP_FAILED) { off = 1; busy = 0; return; }
    events = (Event *)((char *)h + HEADER_BYTES);
    mask = capacity - 1;
    h->capacity = capacity;
    h->base = (uint64_t)&__executable_start;
    h->magic = MAGIC;

    char other[4096];
    snprintf(other, sizeof other, "%s.data", path);
    data_file = open(other, O_RDWR | O_CREAT | O_TRUNC, 0600);
    snprintf(writers_path, sizeof writers_path, "%s.writers", path);
    h->first = keep_first = getenv("CJ_FIRST") != 0;
    if (!keep_first) {                                         // one cell for every 4 bytes. Only cells that are used take real memory
        writers = mmap(0, 1ULL << 40, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
        if (writers == MAP_FAILED) writers = 0;
    }
    pthread_atfork(0, 0, stop_in_child);
    header = h;
    busy = 0;
}
#define RECORDING (!busy && (header || (start(), header)) && !off)

// ---------------------------------------------------------------- events

static inline Writer *writer_of(uint64_t addr) { return &writers[(addr & 0x3fffffffffULL) >> 2]; }

static inline uint64_t read_value(uint64_t addr, int log2size) {
    uint64_t v = 0;
    memcpy(&v, (void *)addr, log2size > 3 ? 8 : 1 << log2size);
    return v;
}

// We are called BEFORE a write. The new value can only be read at the next event.
static inline void finish_write(void) {
    if (unfinished) { Event *e = unfinished; unfinished = 0; e->value = read_value(e->addr, unfinished_size); }
}

static inline Event *add(int kind, int log2size, uint64_t pc, uint64_t addr, uint64_t value) {
    static Event spare;
    if (thread < 0) thread = __atomic_fetch_add(&header->threads, 1, __ATOMIC_RELAXED);
    uint64_t i = __atomic_fetch_add(&header->next, 1, __ATOMIC_RELAXED);
    if (keep_first && i > mask) { off = 1; return &spare; }
    Event *e = &events[i & mask];
    e->head = (pc & 0xffffffffffffULL) | (uint64_t)kind << 48 | (uint64_t)log2size << 52 | (uint64_t)(thread & 511) << 55;
    e->addr = addr;
    e->value = value;
    last_pc = pc;
    return e;
}

#define ACCESS(bytes, log2size) \
    void __sanitizer_cov_load##bytes(void *a) { \
        if (!RECORDING) return; \
        finish_write(); \
        Event *e = add(LOAD, log2size, PC, (uint64_t)a, 0); \
        e->value = read_value((uint64_t)a, log2size); \
    } \
    void __sanitizer_cov_store##bytes(void *a) { \
        if (!RECORDING) return; \
        finish_write(); \
        unfinished = add(STORE, log2size, PC, (uint64_t)a, 0); \
        unfinished_size = log2size; \
        if (writers) { Writer *w = writer_of((uint64_t)a); w->when = header->next - 1; w->head = unfinished->head; } \
    }
ACCESS(1, 0) ACCESS(2, 1) ACCESS(4, 2) ACCESS(8, 3) ACCESS(16, 4)

void __sanitizer_cov_trace_pc_guard(uint32_t *g) { (void)g; if (RECORDING) { finish_write(); add(BLOCK, 0, PC, 0, 0); } }
void __sanitizer_cov_trace_pc_guard_init(uint32_t *a, uint32_t *b) { for (; a < b; a++) *a = 1; }

// site = the line that called this function. The function keeps its own frame address at our frame address: variables are found from there.
void __cyg_profile_func_enter(void *fn, void *site) {
    (void)fn;
    if (RECORDING) { finish_write(); add(ENTER, 0, PC, (uint64_t)site, *(uint64_t *)__builtin_frame_address(0)); }
}
void __cyg_profile_func_exit(void *fn, void *site) {
    (void)fn;
    if (RECORDING) { finish_write(); add(LEAVE, 0, PC, (uint64_t)site, 0); last_pc = (uint64_t)site; }
}

void __sanitizer_malloc_hook(const volatile void *p, size_t n) { if (header && !off && !busy) { finish_write(); add(ALLOC, 0, last_pc, (uint64_t)p, n); } }
void __sanitizer_free_hook(const volatile void *p) { if (header && !off && !busy && p) { finish_write(); add(FREE, 0, last_pc, (uint64_t)p, 0); } }

// ---------------------------------------------------------------- library functions that write memory

static uint64_t save_data(const void *p, size_t n) {
    uint64_t at = __atomic_fetch_add(&data_length, n, __ATOMIC_RELAXED);
    syscall(SYS_pwrite64, data_file, p, n, at);
    return at;
}
static void wrote(const void *to, size_t n, uint64_t pc) {
    if (!RECORDING || !n) return;
    if (n > MAX_COPY) n = MAX_COPY;
    finish_write();
    Event *e = add(COPY, 0, pc, (uint64_t)to, save_data(to, n) << 20 | n);
    if (writers) for (uint64_t a = (uint64_t)to & ~3ULL; a < (uint64_t)to + n; a += 4) { Writer *w = writer_of(a); w->when = header->next - 1; w->head = e->head; }
}
static void copied(const void *to, const void *from, size_t n, uint64_t pc) {
    if (RECORDING && n) { finish_write(); add(FROM, 0, pc, (uint64_t)from, n); }
    wrote(to, n, pc);
}

// Before a function that may wait. If the program is stopped while it waits, then we still know the line.
static void waits(uint64_t pc) { if (RECORDING) { finish_write(); add(WAIT, 0, pc, 0, 0); } }

#define FILL(ret, name, params, args, to, len) \
    ret __real_##name params; \
    ret __wrap_##name params { uint64_t pc = PC; ret r = __real_##name args; wrote(to, len, pc); return r; }
#define READS(ret, name, params, args, to, len) \
    ret __real_##name params; \
    ret __wrap_##name params { uint64_t pc = PC; waits(pc); ret r = __real_##name args; wrote(to, len, pc); return r; }
#define COPYFN(ret, name, params, args, to, from, len) \
    ret __real_##name params; \
    ret __wrap_##name params { uint64_t pc = PC; ret r = __real_##name args; copied(to, from, len, pc); return r; }
#define SPECIAL(name)
#include "library.def"

void *__real_malloc(size_t);
void *__wrap_malloc(size_t n) { last_pc = PC; return __real_malloc(n); }

void *__real_calloc(size_t, size_t);
void *__wrap_calloc(size_t n, size_t size) {
    uint64_t pc = last_pc = PC;
    void *r = __real_calloc(n, size);
    if (r) wrote(r, n * size, pc);
    return r;
}

void *__real_realloc(void *, size_t);
void *__wrap_realloc(void *p, size_t n) {
    uint64_t pc = last_pc = PC;
    size_t old = p && __sanitizer_get_allocated_size ? __sanitizer_get_allocated_size(p) : 0;     // how much is there to copy?
    void *r = __real_realloc(p, n);
    if (r && old) copied(r, p, old < n ? old : n, pc);
    return r;
}

void __real_free(void *);
void __wrap_free(void *p) { last_pc = PC; __real_free(p); }

void __real_qsort(void *, size_t, size_t, int (*)(const void *, const void *));
void __wrap_qsort(void *a, size_t n, size_t size, int (*compare)(const void *, const void *)) {
    uint64_t pc = PC;
    __real_qsort(a, n, size, compare);
    wrote(a, n * size, pc);
}

int __wrap_snprintf(char *to, size_t n, const char *format, ...) {
    uint64_t pc = PC;
    va_list ap;
    va_start(ap, format);
    int r = vsnprintf(to, n, format, ap);                      // the version with v, because the other one is this function
    va_end(ap);
    if (n) wrote(to, strlen(to) + 1, pc);
    return r;
}
int __wrap_sprintf(char *to, const char *format, ...) {
    uint64_t pc = PC;
    va_list ap;
    va_start(ap, format);
    int r = vsprintf(to, format, ap);
    va_end(ap);
    if (r >= 0) wrote(to, r + 1, pc);
    return r;
}

// scanf: the format says which kind of value went into each place
static void scanned(const char *f, va_list ap, int got, uint64_t pc) {
    for (; *f && got > 0; f++) {
        if (*f != '%') continue;
        if (*++f == '%') continue;
        int skip = *f == '*', width = 0, longs = 0, shorts = 0;
        f += skip;
        while (*f >= '0' && *f <= '9') width = width * 10 + *f++ - '0';
        for (; *f && strchr("hlLqjzt", *f); f++) { if (*f == 'h') shorts++; else longs++; }
        int text = *f == 's' || *f == '[';
        size_t n = *f == 'c' ? (width ? width : 1) : strchr("fegaEGA", *f) ? (longs ? 8 : 4) : *f == 'p' || longs ? 8 : shorts == 1 ? 2 : shorts ? 1 : 4;
        if (*f == '[') { f++; if (*f == '^') f++; if (*f == ']') f++; while (*f && *f != ']') f++; }
        if (skip) continue;
        void *to = va_arg(ap, void *);
        wrote(to, text ? strlen(to) + 1 : n, pc);
        got--;
    }
}
#define SCAN(name, real, params, args) \
    int name params { \
        uint64_t pc = PC; \
        va_list ap, again; \
        va_start(ap, f); \
        va_copy(again, ap); \
        waits(pc); \
        int r = real args; \
        scanned(f, again, r, pc); \
        va_end(ap); \
        va_end(again); \
        return r; \
    }
SCAN(__wrap___isoc99_scanf, vscanf, (const char *f, ...), (f, ap))
SCAN(__wrap___isoc99_fscanf, vfscanf, (FILE *s, const char *f, ...), (s, f, ap))
SCAN(__wrap___isoc99_sscanf, vsscanf, (const char *s, const char *f, ...), (s, f, ap))
SCAN(__wrap___isoc23_scanf, vscanf, (const char *f, ...), (f, ap))
SCAN(__wrap___isoc23_fscanf, vfscanf, (FILE *s, const char *f, ...), (s, f, ap))
SCAN(__wrap___isoc23_sscanf, vsscanf, (const char *s, const char *f, ...), (s, f, ap))

// Does this program change something outside of itself? Then we must not simply run it a second time.
static void touched(void) { if (RECORDING) header->touched = 1; }
FILE *__real_fopen(const char *, const char *);
FILE *__wrap_fopen(const char *path, const char *mode) { if (strpbrk(mode, "wa+")) touched(); return __real_fopen(path, mode); }
int __wrap_open(const char *path, int flags, ...) {
    va_list ap;
    va_start(ap, flags);
    mode_t mode = flags & (O_CREAT | O_TMPFILE) ? va_arg(ap, mode_t) : 0;
    va_end(ap);
    if ((flags & O_ACCMODE) != O_RDONLY || flags & O_CREAT) touched();
    return openat(AT_FDCWD, path, flags, mode);
}
#define TOUCH(ret, name, params, args) \
    ret __real_##name params; \
    ret __wrap_##name params { touched(); return __real_##name args; }
TOUCH(int, socket, (int a, int b, int c), (a, b, c))
TOUCH(int, system, (const char *c), (c))
TOUCH(FILE *, popen, (const char *c, const char *m), (c, m))
TOUCH(pid_t, fork, (void), ())
TOUCH(int, unlink, (const char *p), (p))
TOUCH(int, remove, (const char *p), (p))
TOUCH(int, rename, (const char *a, const char *b), (a, b))
TOUCH(int, mkdir, (const char *p, mode_t m), (p, m))

// ---------------------------------------------------------------- what the program prints

static ssize_t printed(void *file, const char *text, size_t n) {        // file: 1 = normal output, 2 = error output
    if (header && !off) { finish_write(); add(PRINT, file == (void *)2, last_pc, save_data(text, n), n); }
    return write((int)(size_t)file, text, n);
}
static FILE *watched(size_t file) {
    FILE *f = fopencookie((void *)file, "w", (cookie_io_functions_t){ .write = printed });
    if (f) setvbuf(f, 0, _IONBF, 0);
    return f;
}

// ---------------------------------------------------------------- the end

// For everything that was read in the part that is left: who wrote it, if that was long ago?
static void save_old_writers(void) {
    static int done;
    if (!header || done || off) return;
    done = 1;
    if (stdin && stdin->_IO_read_base) header->asked = 1;
    finish_write();
    off = 1;
    uint64_t n = header->next, oldest = n > mask + 1 ? n - mask - 1 : 0;
    if (!oldest || !writers) return;
    FILE *f = __real_fopen(writers_path, "w");
    if (!f) return;
    for (uint64_t i = oldest; i < n; i++) {
        Event *e = &events[i & mask];
        if ((e->head >> 48 & 15) != LOAD) continue;
        Writer *w = writer_of(e->addr);
        if (!w->head || w->when >= oldest) continue;
        uint64_t row[3] = { e->addr, w->head, w->when };
        fwrite(row, 8, 3, f);
        w->head = 0;                                           // one row for each place is enough
    }
    fclose(f);
}
static void on_end(int sig) { save_old_writers(); signal(sig, SIG_DFL); raise(sig); }

// Before main: write down the start values of global variables and fixed texts, and the arguments.
__attribute__((constructor(101))) static void begin(int argc, char **argv) {
    start();
    if (!header) return;
    for (int i = 0; i < argc; i++) wrote(argv[i], strlen(argv[i]) + 1, 0);
    if (argc) wrote(argv, (argc + 1) * sizeof *argv, 0);

    static char maps[1 << 18];
    char program[4096] = { 0 };
    busy = 1;
    ssize_t n = 0, got;
    int file = open("/proc/self/maps", O_RDONLY);
    while (file >= 0 && (got = __real_read(file, maps + n, sizeof maps - 1 - n)) > 0) n += got;
    if (file >= 0) close(file);
    if (readlink("/proc/self/exe", program, sizeof program - 1) < 0) program[0] = 0;
    busy = 0;
    size_t length = strlen(program);
    char *state;
    for (char *line = strtok_r(maps, "\n", &state); line && length; line = strtok_r(0, "\n", &state)) {
        char *p;
        uint64_t from = strtoull(line, &p, 16), to = strtoull(p + 1, &p, 16);
        size_t l = strlen(line);
        int readable = p[1] == 'r', code = p[3] == 'x', ours = l > length && !strcmp(line + l - length, program);
        if (ours && readable && !code) for (; from < to; from += MAX_COPY) wrote((void *)from, to - from, 0);
    }

    FILE *out = watched(1), *err = watched(2);
    if (out) stdout = out;
    if (err) stderr = err;
    if (__sanitizer_set_death_callback) __sanitizer_set_death_callback(save_old_writers);
    atexit(save_old_writers);
    int ends[] = { SIGABRT, SIGINT, SIGTERM };                 // the program can still set its own handlers later
    for (int i = 0; i < 3; i++) if (signal(ends[i], on_end) == SIG_IGN) signal(ends[i], SIG_IGN);
}
