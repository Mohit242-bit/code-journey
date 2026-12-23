// OUT 300
#include <stdio.h>
struct box { unsigned char count; };
static void set(struct box *b, int n) {
    b->count = n; /*CAUSE*/
}
int main(void) {
    struct box b;
    set(&b, 300);
    int show = b.count;
    printf("%d\n", show);
    return 0;
}
