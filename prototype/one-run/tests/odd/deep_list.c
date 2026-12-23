#include <stdio.h>
#include <stdlib.h>
struct n { int v; struct n *next; };
int main(void) { struct n *h = NULL; for (int i = 0; i < 3000; i++) { struct n *x = malloc(sizeof *x); x->v = i; x->next = h; h = x; } h->next->next->next = h; int c = 0; for (struct n *p = h; p && c < 9; p = p->next) c++; printf("%d\n", c); return 0; }
