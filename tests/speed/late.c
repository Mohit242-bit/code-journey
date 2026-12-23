#include <stdio.h>
#include <stdlib.h>
struct cfg { int parts; int size; };
static struct cfg *load(void) {
    struct cfg *c = malloc(sizeof *c);
    c->size = 100;
    c->parts = 0;            /* the bad value is born here, at the very start */
    return c;
}
static long work(void) { long s = 0; for (int i = 0; i < 6000000; i++) s += i % 7; return s; }
int main(void) {
    struct cfg *c = load();
    long s = work();         /* tens of millions of events later ... */
    printf("%ld\n", s / c->size);
    printf("%d\n", c->size / c->parts);
    return 0;
}
