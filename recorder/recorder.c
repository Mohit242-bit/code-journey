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
// Three files are written: CJ_FILE (events), CJ_FILE.data (texts and copied memory, also a ring, so it cannot fill the disk),
// CJ_FILE.writers (who wrote a value long ago, before the oldest event that is left).
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <link.h>
#include <pthread.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <poll.h>
#include <sys/epoll.h>
#include <sys/mman.h>
#include <sys/random.h>
#include <sys/resource.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include <wchar.h>

#define MAGIC 0x334a43            // "CJ3"
#define HEADER_BYTES 4096
#define PIECE 65536               // a longer copy becomes more than one event
#define DATA_RING (1ULL << 27)     // so much of the texts and copied memory is kept: 128 MB
#define PC ((uint64_t)__builtin_return_address(0))

enum Kind { LOAD = 1, STORE, BLOCK, ENTER, LEAVE, ALLOC, FREE, PRINT, COPY, FROM, WAIT, PROBLEM, THROW = 14, CAUGHT };       // 13 is used by the engine

typedef struct { uint64_t head, addr, value; } Event;          // head = code address:48 | kind:4 | log2(size):3 | thread:9
typedef struct { uint64_t magic, capacity, next, base, threads, touched, asked, first, data_ring, data_next, ended_by, cut; } Header;
// touched: the program changed something outside, for example a file.  asked: it read from its standard input.  first: the beginning is kept, not the end
// ended_by: 1 + the thread in which the program failed.  cut: with "first", there was no more room for copied memory
typedef struct { uint64_t when, head; } Writer;                // the last write to one place in memory
typedef struct { uint64_t from, to; Writer w; } Range;         // the same for a big piece of memory: one entry is enough for all of it

extern char __executable_start;
extern void __sanitizer_set_death_callback(void (*)(void)) __attribute__((weak));
extern size_t __sanitizer_get_allocated_size(const volatile void *) __attribute__((weak));

static Header *header;
static Event *events;
static uint64_t mask;
static Writer *writers;
static Range ranges[64];
static uint32_t next_range;
static int data_file = -1;
static int off, keep_first;
static char writers_path[4096];

static __thread int thread = -1;
static __thread Event *unfinished;                             // a write that is reported but not done yet
static __thread int unfinished_size;
static __thread uint64_t last_pc;
static __thread uint64_t print_pc;                             // the line that called printf(), as long as we are in it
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
    // Ask for the room now. Without this, a full disk would stop the program in the middle, and it would look like its own mistake.
    while (file >= 0 && capacity > 1024 && fallocate(file, 0, 0, bytes) && errno == ENOSPC) { capacity /= 4; bytes = HEADER_BYTES + capacity * sizeof(Event); }
    if (file < 0 || ftruncate(file, bytes)) { off = 1; busy = 0; return; }
    Header *h = mmap(0, bytes, PROT_READ | PROT_WRITE, MAP_SHARED, file, 0);
    close(file);
    if (h == MAP_FAILED) { off = 1; busy = 0; return; }
    events = (Event *)((char *)h + HEADER_BYTES);
    mask = capacity - 1;
    h->capacity = capacity;
    h->data_ring = DATA_RING;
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

// The place counts on for ever. In the file it goes round in a ring, so the newest 128 MB are there.
static uint64_t save_data(const void *p, size_t n) {
    uint64_t at = __atomic_fetch_add(&header->data_next, n, __ATOMIC_RELAXED), here = at % DATA_RING;
    if (keep_first && at + n > DATA_RING) { header->cut = 1; off = 1; return at; }
    size_t first = n < DATA_RING - here ? n : DATA_RING - here;
    syscall(SYS_pwrite64, data_file, p, first, here);
    if (first < n) syscall(SYS_pwrite64, data_file, (const char *)p + first, n - first, 0);
    return at;
}
// Remember who wrote this memory, for later when the event itself is overwritten.
static void remember(uint64_t to, size_t n, const Event *e) {
    if (!writers) return;
    Writer now = { header->next - 1, e->head };
    if (n <= PIECE) { for (uint64_t a = to & ~3ULL; a < to + n; a += 4) *writer_of(a) = now; return; }
    Range *r = 0;
    for (int i = 0; i < 64 && !r; i++) if (ranges[i].from == to && ranges[i].to == to + n) r = &ranges[i];
    if (!r) r = &ranges[__atomic_fetch_add(&next_range, 1, __ATOMIC_RELAXED) % 64];
    *r = (Range){ to, to + n, now };
}
static void copied(const void *to, const void *from, size_t n, uint64_t pc) {
    if (!RECORDING || !n) return;
    finish_write();
    Event *e = 0;
    for (size_t done = 0, piece; done < n && !off; done += piece) {
        piece = n - done < PIECE ? n - done : PIECE;
        if (from) add(FROM, 0, pc, (uint64_t)from + done, piece);
        uint64_t at = save_data((const char *)to + done, piece);
        e = add(COPY, 0, pc, (uint64_t)to + done, at << 20 | piece);
    }
    if (e) remember((uint64_t)to, n, e);
}
static void wrote(const void *to, size_t n, uint64_t pc) { copied(to, 0, n, pc); }
// The same byte everywhere, for example memset(). The mark is "log2(size) = 1", and the value holds byte:8 | length:56
static void filled(const void *to, int byte, size_t n, uint64_t pc) {
    if (!RECORDING || !n) return;
    finish_write();
    remember((uint64_t)to, n, add(COPY, 1, pc, (uint64_t)to, (uint64_t)(byte & 255) << 56 | n));
}

// Before a function that may wait. If the program is stopped while it waits, then we still know the line.
static void waits(uint64_t pc) { if (RECORDING) { finish_write(); add(WAIT, 0, pc, 0, 0); } }

// For recorder-plus.cc
void cj_wrote(const void *to, size_t n, uint64_t pc) { wrote(to, n, pc); }
void cj_waits(uint64_t pc) { waits(pc); }
void cj_touched(void) { if (RECORDING) header->touched = 1; }
int cj_records(void) { return header && !off; }
void cj_caught(uint64_t frame, uint64_t pc) { if (RECORDING) { finish_write(); add(CAUGHT, 0, pc, 0, frame); } }
void cj_problem(const char *text, size_t n, uint64_t pc) { if (RECORDING) { finish_write(); add(PROBLEM, 1, pc, save_data(text, n), n); } }
void cj_thrown(const char *text, size_t n, uint64_t pc) { if (RECORDING) { finish_write(); add(THROW, 0, pc, save_data(text, n), n); } }

#define FILL(ret, name, params, args, to, len) \
    ret __real_##name params; \
    ret __wrap_##name params { uint64_t pc = PC; ret r = __real_##name args; wrote(to, len, pc); return r; }
#define READS(ret, name, params, args, to, len) \
    ret __real_##name params; \
    ret __wrap_##name params { uint64_t pc = PC; waits(pc); ret r = __real_##name args; wrote(to, len, pc); return r; }
#define COPYFN(ret, name, params, args, to, from, len) \
    ret __real_##name params; \
    ret __wrap_##name params { uint64_t pc = PC; ret r = __real_##name args; copied(to, from, len, pc); return r; }
#define WAITS(ret, name, params, args) \
    ret __real_##name params; \
    ret __wrap_##name params { waits(PC); return __real_##name args; }
#define ENDS(name)
#define SPECIAL(name)
#include "library.def"

void *__real___asan_memset(void *, int, size_t);
void *__wrap___asan_memset(void *d, int c, size_t n) { uint64_t pc = PC; void *r = __real___asan_memset(d, c, n); filled(d, c, n, pc); return r; }

void __real_exit(int) __attribute__((noreturn));
void __real__exit(int) __attribute__((noreturn));
void __real_abort(void) __attribute__((noreturn));
__attribute__((noreturn)) void __wrap_exit(int c) { waits(PC); __real_exit(c); }
__attribute__((noreturn)) void __wrap__exit(int c) { waits(PC); __real__exit(c); }
__attribute__((noreturn)) void __wrap_abort(void) { waits(PC); __real_abort(); }

// strtol(text, &end, 10) writes "end". New compilers call it by another name
#undef ENDS
#define ENDS(ret, name, params, args) \
    ret __real_##name params; \
    ret __wrap_##name params { uint64_t pc = PC; ret r = __real_##name args; if (end) wrote(end, sizeof *end, pc); return r; } \
    ret __wrap___isoc23_##name params { uint64_t pc = PC; ret r = __real_##name args; if (end) wrote(end, sizeof *end, pc); return r; }
ENDS(long, strtol, (const char *s, char **end, int base), (s, end, base))
ENDS(unsigned long, strtoul, (const char *s, char **end, int base), (s, end, base))
ENDS(long long, strtoll, (const char *s, char **end, int base), (s, end, base))
ENDS(unsigned long long, strtoull, (const char *s, char **end, int base), (s, end, base))
ENDS(double, strtod, (const char *s, char **end), (s, end))
ENDS(float, strtof, (const char *s, char **end), (s, end))

// strtok() cuts the text: it writes the end mark of a word into it
char *__real_strtok(char *, const char *);
char *__wrap_strtok(char *s, const char *cut) { uint64_t pc = PC; char *r = __real_strtok(s, cut); if (r) wrote(r + strlen(r), 1, pc); return r; }
char *__real_strtok_r(char *, const char *, char **);
char *__wrap_strtok_r(char *s, const char *cut, char **keep) {
    uint64_t pc = PC;
    char *r = __real_strtok_r(s, cut, keep);
    if (r) wrote(r + strlen(r), 1, pc);
    wrote(keep, sizeof *keep, pc);
    return r;
}

ssize_t __real_getline(char **, size_t *, FILE *);
ssize_t __wrap_getline(char **line, size_t *n, FILE *f) {
    uint64_t pc = PC;
    waits(pc);
    ssize_t r = __real_getline(line, n, f);
    wrote(line, sizeof *line, pc);
    wrote(n, sizeof *n, pc);
    if (r > 0) wrote(*line, r + 1, pc);
    return r;
}
int __real_vasprintf(char **, const char *, va_list);
static int as_text(char **to, const char *format, va_list ap, uint64_t pc) {
    int r = __real_vasprintf(to, format, ap);
    if (r >= 0) { wrote(to, sizeof *to, pc); wrote(*to, r + 1, pc); }
    return r;
}
int __wrap_vasprintf(char **to, const char *format, va_list ap) { return as_text(to, format, ap, PC); }
int __wrap_asprintf(char **to, const char *format, ...) {
    uint64_t pc = PC;
    va_list ap;
    va_start(ap, format);
    int r = as_text(to, format, ap, pc);
    va_end(ap);
    return r;
}

int __real_select(int, fd_set *, fd_set *, fd_set *, struct timeval *);
int __wrap_select(int n, fd_set *a, fd_set *b, fd_set *c, struct timeval *t) {
    uint64_t pc = PC;
    waits(pc);
    int r = __real_select(n, a, b, c, t);
    fd_set *all[] = { a, b, c };
    for (int i = 0; i < 3; i++) if (all[i] && r >= 0) wrote(all[i], sizeof(fd_set), pc);
    return r;
}

void *__real_malloc(size_t);
void *__wrap_malloc(size_t n) { last_pc = PC; return __real_malloc(n); }

void *__real_calloc(size_t, size_t);
void *__wrap_calloc(size_t n, size_t size) {
    uint64_t pc = last_pc = PC;
    void *r = __real_calloc(n, size);
    if (r) filled(r, 0, n * size, pc);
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
    int r = __real_vsnprintf(to, n, format, ap);
    va_end(ap);
    if (n) wrote(to, strlen(to) + 1, pc);
    return r;
}
int __wrap_sprintf(char *to, const char *format, ...) {
    uint64_t pc = PC;
    va_list ap;
    va_start(ap, format);
    int r = __real_vsprintf(to, format, ap);
    va_end(ap);
    if (r >= 0) wrote(to, r + 1, pc);
    return r;
}

// scanf: the format says which kind of value went into each place
static void scanned(const char *f, va_list ap, int got, uint64_t pc) {
    for (; *f; f++) {
        if (*f != '%') continue;
        if (*++f == '%') continue;
        int skip = *f == '*', width = 0, longs = 0, shorts = 0, own = 0, big = 0;
        f += skip;
        while (*f >= '0' && *f <= '9') width = width * 10 + *f++ - '0';
        for (; *f && strchr("hlLqjztm", *f); f++) { if (*f == 'h') shorts++; else if (*f == 'm') own = 1; else longs++; if (*f == 'L') big = 1; }
        if (!*f || (got <= 0 && *f != 'n')) return;
        int text = *f == 's' || *f == '[', wide = longs && (text || *f == 'c'), how = *f;
        size_t n = how == 'c' ? (width ? width : 1) : strchr("fegaEGA", how) ? (big ? 16 : longs ? 8 : 4) : how == 'p' || longs ? 8 : shorts == 1 ? 2 : shorts ? 1 : 4;
        if (how == '[') { f++; if (*f == '^') f++; if (*f == ']') f++; while (*f && *f != ']') f++; }
        if (skip) continue;
        void *to = va_arg(ap, void *);
        if (own) { wrote(to, sizeof to, pc); to = *(void **)to; }                                 // %ms: scanf makes the memory itself
        if (wide) n = how == 'c' ? 4 * (width ? width : 1) : 4 * (wcslen(to) + 1); else if (text) n = strlen(to) + 1;
        wrote(to, n, pc);
        if (how != 'n') got--;                                                                    // %n is not counted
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

static ssize_t printed(void *file, const char *text, size_t n) {        // file: 1 = normal output, 2 = error output.  size: + 2 if we know exactly which line printed
    if (header && !off) { finish_write(); add(PRINT, (file == (void *)2) + (print_pc ? 2 : 0), print_pc ? print_pc : last_pc, save_data(text, n), n); }
    return write((int)(size_t)file, text, n);
}
int __real_setvbuf(FILE *, char *, int, size_t);
static FILE *ours[3], *before[3];                              // our own stdout and stderr, and those of the C library
static FILE *watched(size_t file, FILE *old) {
    FILE *f = fopencookie((void *)file, "w", (cookie_io_functions_t){ .write = printed });
    if (!f) return old;
    __real_setvbuf(f, 0, _IONBF, 0);
    before[file] = old;
    return ours[file] = f;
}
static int which(FILE *f) { return f && f == ours[1] ? 1 : f && f == ours[2] ? 2 : 0; }

// Our own stdout is not a normal file. Functions that would see the difference get the right answer here.
int __real_fileno(FILE *);
int __wrap_fileno(FILE *f) { return which(f) ? which(f) : __real_fileno(f); }
int __real_fileno_unlocked(FILE *);
int __wrap_fileno_unlocked(FILE *f) { return which(f) ? which(f) : __real_fileno_unlocked(f); }
FILE *__real_freopen(const char *, const char *, FILE *);
FILE *__wrap_freopen(const char *path, const char *mode, FILE *f) {
    if (path && strpbrk(mode, "wa+") && RECORDING) header->touched = 1;
    int n = which(f);
    if (n) { f = before[n]; ours[n] = 0; if (n == 1) stdout = f; else stderr = f; }              // from now on the output goes somewhere else
    return __real_freopen(path, mode, f);
}
// Who prints? The return address of the print function is the exact place, also if the line reads no value: puts("hello")
#define PRINTS(ret, name, params, args) \
    ret __real_##name params; \
    ret __wrap_##name params { uint64_t old = print_pc; print_pc = PC; ret r = __real_##name args; print_pc = old; return r; }
PRINTS(int, puts, (const char *s), (s))
PRINTS(int, putchar, (int c), (c))
PRINTS(int, putchar_unlocked, (int c), (c))
PRINTS(int, fputs, (const char *s, FILE *f), (s, f))
PRINTS(int, fputs_unlocked, (const char *s, FILE *f), (s, f))
PRINTS(int, fputc, (int c, FILE *f), (c, f))
PRINTS(int, putc, (int c, FILE *f), (c, f))
PRINTS(int, putc_unlocked, (int c, FILE *f), (c, f))
PRINTS(size_t, fwrite, (const void *p, size_t size, size_t n, FILE *f), (p, size, n, f))
PRINTS(size_t, fwrite_unlocked, (const void *p, size_t size, size_t n, FILE *f), (p, size, n, f))
PRINTS(int, vprintf, (const char *format, va_list ap), (format, ap))
PRINTS(int, vfprintf, (FILE *f, const char *format, va_list ap), (f, format, ap))
#define PRINTF(name, params, real, args) \
    int __wrap_##name params { uint64_t old = print_pc; print_pc = PC; va_list ap; va_start(ap, format); int r = __real_##real args; va_end(ap); print_pc = old; return r; }
PRINTF(printf, (const char *format, ...), vprintf, (format, ap))
PRINTF(fprintf, (FILE *f, const char *format, ...), vfprintf, (f, format, ap))
void __real_perror(const char *);
void __wrap_perror(const char *s) { uint64_t old = print_pc; print_pc = PC; __real_perror(s); print_pc = old; }
// Our stdout keeps nothing back, so every text comes at the moment when its line prints it. A bigger buffer would mix up the lines.
int __wrap_setvbuf(FILE *f, char *room, int mode, size_t n) { return which(f) ? 0 : __real_setvbuf(f, room, mode, n); }
void __real_setbuf(FILE *, char *);
void __wrap_setbuf(FILE *f, char *room) { if (!which(f)) __real_setbuf(f, room); }

// Our stdout only knows normal letters. So a text of wide letters is changed into normal ones first.
static int put_wide(const wchar_t *text, size_t n, FILE *f) {
    mbstate_t state = { 0 };
    char piece[32];
    for (size_t i = 0; i < n; i++) { size_t k = wcrtomb(piece, text[i], &state); if (k == (size_t)-1) return -1; if (fwrite(piece, 1, k, f) != k) return -1; }
    return (int)n;
}
int __real_vfwprintf(FILE *, const wchar_t *, va_list);
static int print_wide(FILE *f, const wchar_t *format, va_list ap) {
    if (!which(f)) return __real_vfwprintf(f, format, ap);
    for (size_t room = 1024; room < 1u << 26; room *= 4) {
        wchar_t *text = __real_malloc(room * sizeof *text);
        va_list again;
        va_copy(again, ap);
        int n = text ? vswprintf(text, room, format, again) : -1;
        va_end(again);
        if (n >= 0) n = put_wide(text, n, f);
        __real_free(text);
        if (n >= 0) return n;
    }
    return -1;
}
int __wrap_vfwprintf(FILE *f, const wchar_t *format, va_list ap) { last_pc = PC; return print_wide(f, format, ap); }
int __wrap_vwprintf(const wchar_t *format, va_list ap) { last_pc = PC; return print_wide(stdout, format, ap); }
int __wrap_fwprintf(FILE *f, const wchar_t *format, ...) { last_pc = PC; va_list ap; va_start(ap, format); int r = print_wide(f, format, ap); va_end(ap); return r; }
int __wrap_wprintf(const wchar_t *format, ...) { last_pc = PC; va_list ap; va_start(ap, format); int r = print_wide(stdout, format, ap); va_end(ap); return r; }
wint_t __real_fputwc(wchar_t, FILE *);
static wint_t put_letter(wchar_t c, FILE *f) { return !which(f) ? __real_fputwc(c, f) : put_wide(&c, 1, f) < 0 ? WEOF : (wint_t)c; }
wint_t __wrap_fputwc(wchar_t c, FILE *f) { last_pc = PC; return put_letter(c, f); }
wint_t __wrap_putwc(wchar_t c, FILE *f) { last_pc = PC; return put_letter(c, f); }
wint_t __wrap_putwchar(wchar_t c) { last_pc = PC; return put_letter(c, stdout); }
int __real_fputws(const wchar_t *, FILE *);
int __wrap_fputws(const wchar_t *text, FILE *f) { last_pc = PC; return which(f) ? put_wide(text, wcslen(text), f) : __real_fputws(text, f); }

// ---------------------------------------------------------------- problems that the checks found, but that do not stop the program

void __ubsan_get_current_report_data(const char **, const char **, const char **, unsigned *, unsigned *, char **) __attribute__((weak));
void __ubsan_on_report(void) {
    if (!RECORDING || !__ubsan_get_current_report_data) return;
    const char *kind = 0, *text = 0, *file = 0;
    char *place = 0, all[1024];
    unsigned line = 0, column = 0;
    __ubsan_get_current_report_data(&kind, &text, &file, &line, &column, &place);
    busy = 1;
    int n = snprintf(all, sizeof all, "%s:%u:%u: runtime error: %s", file ? file : "", line, column, text ? text : "");
    busy = 0;
    if (n >= (int)sizeof all) n = sizeof all - 1;
    finish_write();
    add(PROBLEM, 0, last_pc, save_data(all, n), n);
}

// ---------------------------------------------------------------- the end

// For everything that was read in the part that is left: who wrote it, if that was long ago?
static void save_old_writers(void) {
    static int done;
    if (!header || done || off) return;
    done = 1;
    if (stdin && stdin->_IO_read_base) header->asked = 1;
    header->ended_by = thread + 1;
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
        if (w->when == ~0ULL) continue;                        // one row for each place is enough
        Writer last = *w;
        for (uint32_t k = 0; k < 64 && k < next_range; k++) if (e->addr >= ranges[k].from && e->addr < ranges[k].to && ranges[k].w.when > last.when) last = ranges[k].w;
        w->when = ~0ULL;
        if (!last.head || last.when >= oldest) continue;
        uint64_t row[3] = { e->addr, last.head, last.when };
        fwrite(row, 8, 3, f);
    }
    fclose(f);
}
static void on_end(int sig) { save_old_writers(); signal(sig, SIG_DFL); raise(sig); }

// Which libraries are loaded, and where? One line for each: "address name". The engine only uses those that belong to the project.
static int name_library(struct dl_phdr_info *i, size_t size, void *file) {
    (void)size;
    char line[4200];
    int n = i->dlpi_name && strchr(i->dlpi_name, '/') ? snprintf(line, sizeof line, "%lx %s\n", (unsigned long)i->dlpi_addr, i->dlpi_name) : 0;
    if (n > 0 && n < (int)sizeof line) syscall(SYS_write, *(int *)file, line, (size_t)n);
    return 0;
}

// Is this file the program, or a library of the project? CJ_OWN holds the folders of the project: "/a:/b"
static int is_ours(const char *name) {
    static char program[4096];
    if (!program[0] && readlink("/proc/self/exe", program, sizeof program - 1) < 0) return 0;
    if (!strcmp(name, program)) return 1;
    for (const char *own = getenv("CJ_OWN"); own && *own;) {
        size_t n = strcspn(own, ":");
        if (n && !strncmp(name, own, n) && name[n] == '/') return 1;
        own += n + (own[n] == ':');
    }
    return 0;
}

// The start values of global variables and fixed texts, of everything that is loaded and that we did not see before.
static void look_at_files(void) {
    static uint64_t seen[256];
    static char maps[1 << 18], path[4200];
    static int count;
    busy = 1;
    snprintf(path, sizeof path, "%.*smodules", (int)strlen(writers_path) - 7, writers_path);
    int names = open(path, O_WRONLY | O_CREAT | O_APPEND, 0600);
    if (names >= 0) { dl_iterate_phdr(name_library, &names); close(names); }

    ssize_t n = 0, got;
    int file = open("/proc/self/maps", O_RDONLY);
    while (file >= 0 && (got = __real_read(file, maps + n, sizeof maps - 1 - n)) > 0) n += got;
    if (file >= 0) close(file);
    maps[n] = 0;
    char *state;
    for (char *line = strtok_r(maps, "\n", &state); line; line = strtok_r(0, "\n", &state)) {
        char *p, *name = strchr(line, '/');
        uint64_t from = strtoull(line, &p, 16), to = strtoull(p + 1, &p, 16);
        int readable = p[1] == 'r', code = p[3] == 'x', old = 0;
        if (!name || !readable || code || !is_ours(name)) continue;
        for (int i = 0; i < count; i++) old |= seen[i] == from;
        if (old) continue;
        if (count < 256) seen[count++] = from;
        busy = 0;
        wrote((void *)from, to - from, 0);
        busy = 1;
    }
    busy = 0;
}
void *__real_dlopen(const char *, int);
// A plug-in of the project: the one that we built lies in our copy of the project (CJ_TREE), at the same place as in the folder of the user (CJ_ROOT).
static const char *our_copy(const char *name, char *to, size_t size) {
    const char *root = getenv("CJ_ROOT"), *tree = getenv("CJ_TREE");
    char here[4096], full[8300];
    if (!name || !root || !tree || !strchr(name, '/')) return name;
    while (name[0] == '.' && name[1] == '/') name += 2;
    if (name[0] == '/') snprintf(full, sizeof full, "%s", name); else if (getcwd(here, sizeof here)) snprintf(full, sizeof full, "%s/%s", here, name); else return name;
    size_t n = strlen(root);
    if (strncmp(full, root, n) || full[n] != '/') return 0;
    snprintf(to, size, "%s%s", tree, full + n);
    return access(to, R_OK) ? 0 : to;
}
void *__wrap_dlopen(const char *name, int how) {
    if (!RECORDING) return __real_dlopen(name, how);
    char other[8300];
    waits(PC);
    busy = 1;
    const char *copy = our_copy(name, other, sizeof other);
    busy = 0;
    void *r = __real_dlopen(copy ? copy : name, how);
    if (r) look_at_files();
    return r;
}

// Before main: write down the start values of global variables and fixed texts, and the arguments.
__attribute__((constructor(101))) static void begin(int argc, char **argv) {
    start();
    if (!header) return;
    for (int i = 0; i < argc; i++) wrote(argv[i], strlen(argv[i]) + 1, 0);
    if (argc) wrote(argv, (argc + 1) * sizeof *argv, 0);
    look_at_files();

    // Our build uses more room for every call than the normal one. So a healthy deep recursion gets more room too.
    struct rlimit room;
    if (!getrlimit(RLIMIT_STACK, &room) && room.rlim_cur != RLIM_INFINITY && room.rlim_cur < 64u << 20) { rlim_t most = 64u << 20; room.rlim_cur = room.rlim_max < most ? room.rlim_max : most; setrlimit(RLIMIT_STACK, &room); }

    stdout = watched(1, stdout);
    stderr = watched(2, stderr);
    if (__sanitizer_set_death_callback) __sanitizer_set_death_callback(save_old_writers);
    atexit(save_old_writers);
    int ends[] = { SIGABRT, SIGINT, SIGTERM };                 // the program can still set its own handlers later
    for (int i = 0; i < 3; i++) if (signal(ends[i], on_end) == SIG_IGN) signal(ends[i], SIG_IGN);
}
