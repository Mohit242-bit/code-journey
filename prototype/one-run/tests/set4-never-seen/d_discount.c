// OUT 900
#include <stdio.h>
struct bill { int total; int discount; };
static int rate(int total) {
    if (total > 1000) return 10; /*CAUSE*/
    return 0;
}
static void apply(struct bill *b) {
    b->discount = b->total * rate(b->total) / 100;
    b->total -= b->discount;
}
int main(void) {
    struct bill b = {1000, 0};
    apply(&b);
    printf("%d\n", b.total);
    return 0;
}
