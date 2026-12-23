#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static int by_name(char **a, char **b) { return strcmp(*a, *b); }
static void show(char *s) { printf("%s ", s); }
typedef void (*visit)(void *);
int main(void) { char *w[] = { "pear", "apple", "fig" }; qsort(w, 3, sizeof *w, (int (*)(const void *, const void *))by_name); visit v = (visit)show; for (int i = 0; i < 3; i++) v(w[i]); puts(""); return 0; }
