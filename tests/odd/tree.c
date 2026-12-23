#include <stdio.h>
#include <stdlib.h>
struct node { int v; struct node *left, *right; };
static struct node *put(struct node *t, int v) { if (!t) { t = calloc(1, sizeof *t); t->v = v; } else if (v < t->v) t->left = put(t->left, v); else t->right = put(t->right, v); return t; }
int main(void) { struct node *t = NULL; int a[] = {5, 3, 8, 1, 4}; for (int i = 0; i < 5; i++) t = put(t, a[i]); printf("%d %d\n", t->left->v, t->right->v); return 0; }
