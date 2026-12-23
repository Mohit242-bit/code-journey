//
#include <stdio.h>
#include <stdlib.h>
struct item { int price; };
static void drop(struct item *it) {
    free(it); /*CAUSE*/
}
int main(void) {
    struct item *it = malloc(sizeof *it);
    it->price = 40;
    drop(it);
    printf("%d\n", it->price);
    return 0;
}
