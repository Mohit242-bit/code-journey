#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef struct node { char name[8]; struct node *next, *prev; struct { int x, y; } at; struct node *kids[3]; } node;
static node *new_node(const char *n) { node *p = calloc(1, sizeof *p); strncpy(p->name, n, 7); p->next = p->prev = p; return p; }
static void insert(node *list, node *n) { n->next = list; n->prev = list->prev; list->prev->next = n; list->prev = n; }
int main(void) { node *l = new_node("head"); insert(l, new_node("a")); insert(l, new_node("b")); l->kids[1] = new_node("kid"); int c = 0; for (node *p = l->next; p != l; p = p->next) { c++; p->at.x = c; } printf("%d %s\n", c, l->prev->name);
  free(l->kids[1]); for (node *p = l->next; p != l;) { node *q = p->next; free(p); p = q; } free(l); return 0; }
