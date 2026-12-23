// OUT 7
#include <stdio.h>
static int cached = -1;
static int price(int item) {
    if (cached >= 0) return cached; /*CAUSE*/
    cached = item == 1 ? 5 : 7;
    return cached;
}
int main(void) {
    price(1);
    int p = price(2);
    printf("%d\n", p);
    return 0;
}
