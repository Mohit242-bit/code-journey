// OUT 4
#include <stdio.h>
struct ring { int v[4], head, tail, n; };
static void push(struct ring *r, int x) {
    r->v[r->tail] = x;
    r->tail = (r->tail + 1) % 4;
    if (r->n < 4) r->n++; /*CAUSE*/
}
static int pop(struct ring *r) {
    int x = r->v[r->head];
    r->head = (r->head + 1) % 4;
    r->n--;
    return x;
}
int main(void) {
    struct ring r = {{0}, 0, 0, 0};
    for (int i = 1; i <= 7; i++) push(&r, i);
    int x = pop(&r);
    printf("%d\n", x);
    return 0;
}
