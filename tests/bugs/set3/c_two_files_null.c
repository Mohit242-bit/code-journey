//
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
struct user { const char *city; };
struct db { struct user *list[4]; int n; };
static struct user *lookup(struct db *d, const char *city) {
    for (int i = 0; i < d->n; i++)
        if (strcmp(d->list[i]->city, city) == 0) return d->list[i];
    return NULL; /*CAUSE*/
}
static const char *city_of(struct user *u) { return u->city; }
static void show(struct user *u) { printf("%s\n", city_of(u)); }
int main(void) {
    struct user a = {"pune"};
    struct db d = {{&a}, 1};
    struct user *found = lookup(&d, "delhi");
    show(found);
    return 0;
}
