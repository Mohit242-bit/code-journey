//
#include <stdlib.h>
#include <string.h>
typedef struct N { char k[8]; struct N *next; } N;
static N *add(N *h, const char *k) { N *n = malloc(sizeof *n); strcpy(n->k, k); n->next = h; return n; }
static void del(N **h, const char *k) {
    N *prev = NULL; /*CAUSE*/
    for (N *p = *h; p; prev = p, p = p->next)
        if (!strcmp(p->k, k)) { prev->next = p->next; free(p); return; }
}
int main(void) { N *h = add(add(NULL, "a"), "b"); del(&h, "b"); return 0; }
