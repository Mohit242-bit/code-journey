//
#include <stdio.h>
#include <stdlib.h>
struct n { int v; struct n *next; };
static struct n *one(int v) {
    struct n *p = malloc(sizeof *p); /*CAUSE*/
    p->v = v;
    return p;
}
int main(void) {
    struct n *a = one(1);
    int s = 0;
    for (struct n *p = a; p; p = p->next)
        s += p->v;
    printf("%d\n", s);
    return 0;
}
