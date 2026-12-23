//
#include <stdio.h>
struct opt { int width; int cols; };
static void defaults(struct opt *o) {
    o->width = 80;
    o->cols = 0; /*CAUSE*/
}
static int each(const struct opt *o) { return o->width / o->cols; }
int main(void) {
    struct opt o;
    defaults(&o);
    printf("%d\n", each(&o));
    return 0;
}
