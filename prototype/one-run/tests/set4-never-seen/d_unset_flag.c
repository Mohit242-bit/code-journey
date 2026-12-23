//
#include <stdio.h>
struct job { int id; int done; };
static struct job make(int id) {
    struct job j; /*CAUSE*/
    j.id = id;
    return j;
}
int main(void) {
    struct job j = make(3);
    if (j.done) printf("done\n"); else printf("open\n");
    return 0;
}
