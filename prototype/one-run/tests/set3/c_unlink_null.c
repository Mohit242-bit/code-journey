//
#include <stdio.h>
#include <stdlib.h>
struct node { int v; struct node *l, *r; };
static struct node *leaf(int v) { struct node *x = calloc(1, sizeof *x); x->v = v; return x; }
static int smallest(struct node *t) {
    while (t->l) t = t->l;
    return t->v;
}
int main(void) {
    struct node *root = leaf(5);
    root->r = leaf(8);
    root->r = root->r->r; /*CAUSE*/
    printf("%d\n", smallest(root->r));
    return 0;
}
