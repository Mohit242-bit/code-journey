//
#include <stdio.h>
static int down(int n) {
    if (n == 0) return 0; /*CAUSE*/
    return 1 + down(n - 2);
}
int main(void) {
    printf("%d\n", down(7));
    return 0;
}
