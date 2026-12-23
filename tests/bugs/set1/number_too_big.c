//
#include <stdio.h>
static int area(int a, int b) {
    int r = a * b; /*CAUSE*/
    return r;
}
int main(void) {
    printf("%d\n", area(70000, 70000));
    return 0;
}
