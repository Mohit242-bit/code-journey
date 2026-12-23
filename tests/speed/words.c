#include <stdio.h>
#include <stdlib.h>
#include <string.h>
struct w { char *text; int count; struct w *next; };
static struct w *table[4096];
static unsigned hash(const char *s) { unsigned h = 5381; while (*s) h = h * 33 + (unsigned char)*s++; return h & 4095; }
static struct w *add(const char *s) {
    unsigned h = hash(s);
    for (struct w *p = table[h]; p; p = p->next) if (!strcmp(p->text, s)) { p->count++; return p; }
    struct w *p = malloc(sizeof *p); p->text = malloc(strlen(s) + 1); strcpy(p->text, s); p->count = 1; p->next = table[h]; table[h] = p; return p;
}
int main(void) {
    char t[32]; long n = 0;
    for (int i = 0; i < 150000; i++) { int v = (i * 7919) % 20000; int k = 0; do { t[k++] = 'a' + v % 26; v /= 26; } while (v); t[k] = 0; n += add(t)->count; }
    printf("%ld\n", n);
    return 0;
}
