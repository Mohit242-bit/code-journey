//
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
struct person { char *name; char *mail; };
static struct person *person(const char *name) {
    struct person *p = malloc(sizeof *p);
    p->name = strdup(name);
    p->mail = NULL; /*CAUSE*/
    return p;
}
static int mail_length(const struct person *p) {
    const char *m = p->mail;
    int n = 0;
    while (m[n]) n++;
    return n;
}
int main(void) {
    struct person *p = person("asha");
    printf("%d\n", mail_length(p));
    return 0;
}
