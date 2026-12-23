#include <stdio.h>
#define LOOP(i, n) for (int i = 0; i < (n); i++)
#define MAX(a, b) ((a) > (b) ? (a) : (b))
#define TWICE(x) do { x; \
    x; } while (0)
static void duff(char *to, const char *from, int count) { int n = (count + 7) / 8; switch (count % 8) { case 0: do { *to++ = *from++; case 7: *to++ = *from++; case 6: *to++ = *from++; case 5: *to++ = *from++; case 4: *to++ = *from++; case 3: *to++ = *from++; case 2: *to++ = *from++; case 1: *to++ = *from++; } while (--n > 0); } }
int main(void) {
    int s = 0, i, j; char b[20] = {0};
    LOOP(k, 3) { s += k; } LOOP(p, 2) LOOP(q, 2) s += p * q;
    TWICE(s++);
    for (i = 0, j = 10; i < j; i++, j--) if (i == 3) continue; else if (i == 4) break; else s += MAX(i, j);
again:
    if (s < 40) { s += 7; goto again; }
    do s--; while (s % 5);
    for (;;) { if (s-- < 30) break; }
    while (s > 20) s -= 3;
    switch (s) { case 1: puts("no"); break; case 18: case 19: case 20: puts("in"); /* fall */ default: puts("through"); }
    duff(b, "hello, duffs", 12);
    s = s ? s > 5 ? 1 : 2 : 3; int x = (s++, s * 2);
    int a[3] = {0}, *p = a; *p++ = 1; *p++ = 2; *p = 3; a[a[0]] += 5;
    printf("%d %d %s %d%d%d\n", s, x, b, a[0], a[1], a[2]);
    return 0;
}
