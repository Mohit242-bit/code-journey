// OUT 12
#include <stdio.h>
struct rect { int w, h; };
static int area(struct rect r) {
    int a = r.w * r.w; /*CAUSE*/
    return a;
}
int main(void) {
    struct rect r = {3, 4};
    int a = area(r);
    printf("%d\n", a);
    return 0;
}
