// OUT 3
#include <stdio.h>
static int minus(int a, int b) {
    return a - b;
}
int main(void) {
    int x = 10, y = 7;
    int d = minus(y, x); /*CAUSE*/
    printf("%d\n", d);
    return 0;
}
