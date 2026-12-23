// OUT 20
#include <stdio.h>
static int average(int a, int b) {
    return a + b / 2; /*CAUSE*/
}
int main(void) {
    int v = average(10, 30);
    printf("%d\n", v);
    return 0;
}
