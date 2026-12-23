// OUT 9
#include <stdio.h>
struct p { int x, y; };
int main(void) {
    struct p a = {1, 9}, b, c;
    b = a;
    b.y = b.x; /*CAUSE*/
    c = b;
    int show = c.y;
    printf("%d\n", show);
    return 0;
}
