//
#include <stdio.h>
#include <stdlib.h>
struct cfg { int step; };
struct app { struct cfg *cfg; };
static struct app *make(void) {
    struct app *a = calloc(1, sizeof *a);
    a->cfg = calloc(1, sizeof *a->cfg); /*CAUSE*/
    return a;
}
static int pages(struct app *a, int n) { return n / a->cfg->step; }
int main(void) {
    struct app *a = make();
    printf("%d\n", pages(a, 100));
    return 0;
}
