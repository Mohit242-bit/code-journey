#include <stdio.h>
#include <stdbool.h>
#include <stdint.h>
#include <complex.h>
#include <stdatomic.h>
#include <stdarg.h>
#include <stdlib.h>
#include <string.h>
#include <alloca.h>
struct bits { unsigned a : 3; signed b : 5; unsigned : 0; unsigned c : 9; };
union both { int i; float f; unsigned char b[4]; };
struct any { int kind; union { int i; double d; }; struct { short x, y; }; };
struct flex { int n; int data[]; };
struct big { long v[20]; };
enum colour { RED = -1, GREEN, BLUE = 10 };
typedef int (*op)(int, int);
static int add(int a, int b) { return a + b; }
static int sum(int n, ...) { va_list ap; va_start(ap, n); int s = 0; while (n--) s += va_arg(ap, int); va_end(ap); return s; }
static struct big make(long k) { struct big b; for (int i = 0; i < 20; i++) b.v[i] = k * i; return b; }
static long last(struct big b) { return b.v[19]; }
static int old(a, b) int a; char b; { return a + b; }
static int counter(void) { static int n = 5; return n++; }
int main(void) {
    struct bits b = { 5, -7, 300 }; b.a++; b.b--;
    union both u; u.f = 1.5f;
    struct any y = { .kind = 2, .d = 2.25, .x = 3, .y = -4 };
    struct flex *f = malloc(sizeof *f + 3 * sizeof(int)); f->n = 3; for (int i = 0; i < f->n; i++) f->data[i] = i * i;
    enum colour c = BLUE; bool yes = 3; long double ld = 1.25L; __int128 huge = (__int128)1 << 100; double complex z = 1 + 2 * I;
    atomic_int at = 0; atomic_fetch_add(&at, 4);
    op ops[2] = { add, NULL }; int n = 4; int vla[n]; for (int i = 0; i < n; i++) vla[i] = i;
    char *al = alloca(10); strcpy(al, "alloca");
    int *lit = (int[]){ 1, 2, 3 };
    int t = ({ int q = 5; q * 2; });
    const char *g = _Generic(n, int: "int", default: "other");
    uint8_t small = 250; small += 10; int64_t neg = INT64_MIN; float fl = 0.1f;
    int m[2][3] = { { 1, 2, 3 }, { 4, 5, 6 } };
    printf("%d %d %d %d\n", b.a, b.b, b.c, u.b[3]);
    printf("%d %.2f %d %d %d\n", y.kind, y.d, y.x, y.y, f->data[2]);
    printf("%d %d %.2Lf %d %.1f\n", c, yes, ld, (int)(huge >> 98), cimag(z));
    printf("%d %d %d %s %d %d %s\n", at, ops[0](2, 3), vla[3], al, lit[1], t, g);
    printf("%d %lld %.3f %d %d\n", small, (long long)neg, fl, m[1][2], sum(3, 1, 2, 3));
    printf("%ld %d %d %d\n", last(make(3)), old(1, 'a'), counter(), counter());
    free(f);
    return 0;
}
