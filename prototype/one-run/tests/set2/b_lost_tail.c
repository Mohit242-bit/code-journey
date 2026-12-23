//
#include <stdio.h>
#include <stdlib.h>
struct n { int v; struct n *next; };
struct q { struct n *head, *tail; };
static void put(struct q *q, int v) {
    struct n *x = calloc(1, sizeof *x); x->v = v;
    if (q->tail) q->tail->next = x; else q->head = x;
    q->tail = x;
}
static void take(struct q *q) {
    struct n *x = q->head;
    q->head = x->next; /*CAUSE*/
    free(x);
}
int main(void) {
    struct q q = {0};
    put(&q, 1);
    take(&q);
    put(&q, 2);
    printf("%d\n", q.head->v);
    return 0;
}
