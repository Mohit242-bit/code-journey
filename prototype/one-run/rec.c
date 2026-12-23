// rec.c - records ONE run of a program. Test code, not the product.
// clang puts a call to us before every memory read and write (-fsanitize-coverage=trace-loads,trace-stores),
// at the start of every small block of code (trace-pc-guard) and around every function (-finstrument-functions).
// Every event is 24 bytes and goes into a file in memory (mmap), so the recording survives a crash.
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
#include <sys/syscall.h>
#include <unistd.h>

enum { LOAD = 1, STORE, EDGE, ENTER, LEAVE, ALLOC, FREE, PRINT, COPY, FROM };
typedef struct { uint64_t head, addr, val; } Ev;                 // head = pc:48 | kind:4 | log2(size):3 | thread:9
typedef struct { uint64_t magic, cap, next, base, threads, argc; uint64_t argv[64]; } Head;
typedef struct { uint64_t when, head; } Writer;                  // who wrote this place last?
extern char __executable_start;
static Head *H; static Ev *L; static uint64_t mask; static Writer *W;
static int blobfd = -1; static uint64_t bloboff; static int off; static int first;    // first: keep the beginning of the run, not the end (for Compare)
static __thread int tid = -1; static __thread Ev *pend; static __thread int psize; static __thread uint64_t lastpc; static __thread int busy;     // busy: we are inside our own code, do not record it
#define PC ((uint64_t)__builtin_return_address(0))
#define SHADOW(a) (&W[((a) & 0x3fffffffffULL) >> 2])

static void child(void) { off = 1; }                             // a forked child must not write into our recording
static void init(void) {
    if (H || off || busy) return;
    busy = 1;
    const char *f = getenv("CJ_FILE"), *n = getenv("CJ_EVENTS");
    if (!f) { off = 1; busy = 0; return; }
    uint64_t cap = 1; while (cap < (n ? strtoull(n, 0, 10) : 1u << 22)) cap *= 2;
    size_t bytes = 4096 + cap * sizeof(Ev);
    int fd = open(f, O_RDWR | O_CREAT | O_TRUNC, 0600);
    if (fd < 0 || ftruncate(fd, bytes)) { off = 1; return; }
    Head *h = mmap(0, bytes, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
    if (h == MAP_FAILED) { off = 1; return; }
    close(fd); L = (Ev *)((char *)h + 4096); mask = cap - 1; h->cap = cap; h->magic = 0x434a31; h->base = (uint64_t)&__executable_start;
    char b[512]; snprintf(b, sizeof b, "%s.blob", f); blobfd = open(b, O_RDWR | O_CREAT | O_TRUNC, 0600);
    first = getenv("CJ_FIRST") != 0;
    if (getenv("CJ_WRITERS")) { W = mmap(0, 1ULL << 40, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0); if (W == MAP_FAILED) W = 0; }
    pthread_atfork(0, 0, child); H = h; busy = 0;
}
static inline uint64_t rd(uint64_t a, int lg) { uint64_t v = 0; memcpy(&v, (void *)a, lg > 3 ? 8 : 1 << lg); return v; }
static inline void settle(void) { if (pend) { Ev *e = pend; pend = 0; e->val = rd(e->addr, psize); } }   // the write is done now: note the new value
static inline Ev *put(int kind, int lg, uint64_t pc, uint64_t addr, uint64_t val) {
    if (tid < 0) tid = __atomic_fetch_add(&H->threads, 1, __ATOMIC_RELAXED);
    uint64_t i = __atomic_fetch_add(&H->next, 1, __ATOMIC_RELAXED); if (first && i > mask) { static Ev spare; off = 1; H->next = mask + 1; return &spare; }
    Ev *e = &L[i & mask];
    e->head = (pc & 0xffffffffffffULL) | (uint64_t)kind << 48 | (uint64_t)lg << 52 | (uint64_t)(tid & 511) << 55; e->addr = addr; e->val = val; lastpc = pc;
    return e;
}
#define ON !busy && (H || (init(), H)) && !off
#define RW(n, lg) \
    void __sanitizer_cov_load##n(void *a) { if (ON) { settle(); Ev *e = put(LOAD, lg, PC, (uint64_t)a, 0); e->val = rd((uint64_t)a, lg); } } \
    void __sanitizer_cov_store##n(void *a) { if (ON) { settle(); pend = put(STORE, lg, PC, (uint64_t)a, 0); psize = lg; \
        if (W) { Writer *w = SHADOW((uint64_t)a); w->when = H->next - 1; w->head = pend->head; } } }
RW(1, 0) RW(2, 1) RW(4, 2) RW(8, 3) RW(16, 4)
void __sanitizer_cov_trace_pc_guard(uint32_t *g) { if (ON) { settle(); put(EDGE, 0, PC, 0, 0); } }
void __sanitizer_cov_trace_pc_guard_init(uint32_t *a, uint32_t *b) { for (; a < b; a++) *a = 1; }
void __cyg_profile_func_enter(void *fn, void *site) { if (ON) { settle(); put(ENTER, 0, PC, (uint64_t)fn, *(uint64_t *)__builtin_frame_address(0)); } }
void __cyg_profile_func_exit(void *fn, void *site) { if (ON) { settle(); put(LEAVE, 0, PC, (uint64_t)fn, 0); } }
void __sanitizer_malloc_hook(const volatile void *p, size_t n) { if (H && !off) { settle(); put(ALLOC, 0, lastpc, (uint64_t)p, n); } }
void __sanitizer_free_hook(const volatile void *p) { if (H && !off && p) { settle(); put(FREE, 0, lastpc, (uint64_t)p, 0); } }

// ---- library functions that write memory without telling the compiler ----
static uint64_t blob(const void *p, size_t n) { uint64_t o = __atomic_fetch_add(&bloboff, n, __ATOMIC_RELAXED); syscall(SYS_pwrite64, blobfd, p, n, o); return o; }
static void copied(const void *d, size_t n, uint64_t pc) {
    if (!(ON) || !n) return;
    if (n > 65536) n = 65536;
    settle(); Ev *e = put(COPY, 0, pc, (uint64_t)d, blob(d, n) << 20 | n);
    if (W) for (uint64_t a = (uint64_t)d & ~3ULL; a < (uint64_t)d + n; a += 4) { Writer *w = SHADOW(a); w->when = H->next - 1; w->head = e->head; }
}
static void moved(const void *d, const void *s, size_t n, uint64_t pc) { if (ON && n) { settle(); put(FROM, 0, pc, (uint64_t)s, n); } copied(d, n, pc); }      // a copy: also note where it came from
#define MOVE(ret, name, params, args, dst, from, len) ret __real_##name params; ret __wrap_##name params { uint64_t pc = PC; ret r = __real_##name args; moved(dst, from, len, pc); return r; }
#define WRAP(ret, name, params, args, dst, len) ret __real_##name params; ret __wrap_##name params { uint64_t pc = PC; ret r = __real_##name args; copied(dst, len, pc); return r; }
MOVE(void *, __asan_memcpy, (void *d, const void *s, size_t n), (d, s, n), d, s, n)
MOVE(void *, __asan_memmove, (void *d, const void *s, size_t n), (d, s, n), d, s, n)
WRAP(void *, __asan_memset, (void *d, int c, size_t n), (d, c, n), d, n)
MOVE(char *, strcpy, (char *d, const char *s), (d, s), d, s, strlen(d) + 1)
MOVE(char *, strncpy, (char *d, const char *s, size_t n), (d, s, n), d, s, n)
WRAP(char *, strcat, (char *d, const char *s), (d, s), d, strlen(d) + 1)
WRAP(char *, fgets, (char *d, int n, FILE *f), (d, n, f), d, r ? strlen(d) + 1 : 0)
WRAP(ssize_t, read, (int fd, void *d, size_t n), (fd, d, n), d, r > 0 ? (size_t)r : 0)
WRAP(size_t, fread, (void *d, size_t s, size_t n, FILE *f), (d, s, n, f), d, r * s)
void *__real_calloc(size_t, size_t); void *__wrap_calloc(size_t n, size_t s) { uint64_t pc = PC; lastpc = pc; void *r = __real_calloc(n, s); if (r) copied(r, n * s, pc); return r; }
extern size_t __sanitizer_get_allocated_size(const volatile void *) __attribute__((weak));
void *__real_realloc(void *, size_t); void *__wrap_realloc(void *p, size_t n) { uint64_t pc = PC; lastpc = pc; size_t old = p && __sanitizer_get_allocated_size ? __sanitizer_get_allocated_size(p) : 0; void *r = __real_realloc(p, n); if (r && old) copied(r, old < n ? old : n, pc); return r; }
void *__real_malloc(size_t); void *__wrap_malloc(size_t n) { lastpc = PC; return __real_malloc(n); }
void __real_free(void *); void __wrap_free(void *p) { lastpc = PC; __real_free(p); }
void __real_qsort(void *, size_t, size_t, int (*)(const void *, const void *));
void __wrap_qsort(void *b, size_t n, size_t s, int (*c)(const void *, const void *)) { uint64_t pc = PC; __real_qsort(b, n, s, c); copied(b, n * s, pc); }
int __wrap_snprintf(char *d, size_t n, const char *f, ...) { uint64_t pc = PC; va_list ap; va_start(ap, f); int r = vsnprintf(d, n, f, ap); va_end(ap); if (n) copied(d, strlen(d) + 1, pc); return r; }
int __wrap_sprintf(char *d, const char *f, ...) { uint64_t pc = PC; va_list ap; va_start(ap, f); int r = vsprintf(d, f, ap); va_end(ap); copied(d, r + 1, pc); return r; }
static void scanned(const char *f, va_list ap, int got, uint64_t pc) {
    for (; *f && got > 0; f++) {
        if (*f != '%') continue;
        if (*++f == '%') continue;
        int skip = *f == '*', w = 0, l = 0, h = 0; f += skip;
        while (*f >= '0' && *f <= '9') w = w * 10 + *f++ - '0';
        for (; strchr("hlLqjzt", *f); f++) { if (*f == 'h') h++; else l++; }
        size_t n = *f == 'c' ? (w ? w : 1) : strchr("fegaEGA", *f) ? (l ? 8 : 4) : *f == 'p' ? 8 : l ? 8 : h == 1 ? 2 : h ? 1 : 4; int str = *f == 's' || *f == '[';
        if (*f == '[') { f++; if (*f == '^') f++; if (*f == ']') f++; while (*f && *f != ']') f++; }
        if (skip) continue;
        void *p = va_arg(ap, void *); copied(p, str ? strlen(p) + 1 : n, pc); got--;
    }
}
#define SCAN(name, real, params, args) int name params { uint64_t pc = PC; va_list ap, aq; va_start(ap, f); va_copy(aq, ap); int r = real args; scanned(f, aq, r, pc); va_end(ap); va_end(aq); return r; }
SCAN(__wrap___isoc99_scanf, vscanf, (const char *f, ...), (f, ap))
SCAN(__wrap___isoc99_fscanf, vfscanf, (FILE *s, const char *f, ...), (s, f, ap))
SCAN(__wrap___isoc99_sscanf, vsscanf, (const char *s, const char *f, ...), (s, f, ap))

// ---- what the program prints, joined to the step that printed it ----
static ssize_t out(void *c, const char *b, size_t n) { if (H && !off) { settle(); put(PRINT, 0, lastpc, blob(b, n), n); } return write(1, b, n); }
static void death(void) {                                        // the run is over: for everything read in the window, save who wrote it BEFORE the window
    static int done; if (!H || off || !W || done) return;
    done = 1; settle(); off = 1; char b[512]; snprintf(b, sizeof b, "%s.writers", getenv("CJ_FILE")); FILE *f = fopen(b, "w"); if (!f) return;
    uint64_t n = H->next, from = n > mask + 1 ? n - mask - 1 : 0;
    for (uint64_t i = from; i < n; i++) { Ev *e = &L[i & mask]; if ((e->head >> 48 & 15) == LOAD) { Writer *w = SHADOW(e->addr); if (w->head && w->when < from) { uint64_t r[3] = { e->addr, w->head, w->when }; fwrite(r, 8, 3, f); } } }
    fclose(f);
}
static void onabort(int sig) { death(); signal(sig, SIG_DFL); raise(sig); }
extern void __sanitizer_set_death_callback(void (*)(void)) __attribute__((weak));
__attribute__((constructor(101))) static void begin(int argc, char **argv) {
    init(); if (!H) return;
    H->argc = argc; for (int i = 0; i < argc && i < 64; i++) { H->argv[i] = (uint64_t)argv[i]; copied(argv[i], strlen(argv[i]) + 1, 0); }
    if (argc) copied(argv, (argc + 1) * 8, 0);
    static char maps[1 << 18]; int fd = open("/proc/self/maps", O_RDONLY); ssize_t r, n = 0; busy = 1;                // starting values of globals and fixed texts
    while (fd >= 0 && (r = __real_read(fd, maps + n, sizeof maps - 1 - n)) > 0) n += r;
    close(fd); char exe[512] = {0}; if (readlink("/proc/self/exe", exe, 511) < 0) exe[0] = 0;
    busy = 0;
    for (char *l = strtok(maps, "\n"); l; l = strtok(0, "\n")) {
        char *q; uint64_t a = strtoull(l, &q, 16), z = strtoull(q + 1, &q, 16);
        size_t le = strlen(l), ex = strlen(exe); if (ex && le > ex && !strcmp(l + le - ex, exe) && q[1] == 'r' && q[3] != 'x') for (; a < z; a += 65536) copied((void *)a, z - a, 0);
    }
    FILE *o = fopencookie(0, "w", (cookie_io_functions_t){.write = out}); if (o) { setvbuf(o, 0, _IONBF, 0); stdout = o; }
    if (__sanitizer_set_death_callback) __sanitizer_set_death_callback(death);
    if (W) { atexit(death); signal(SIGABRT, onabort); }
}
