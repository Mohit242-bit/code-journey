// OUT 120
#include <stdio.h>
static int fact(int n) {
    if (n <= 1) return 0; /*CAUSE*/
    return n * fact(n - 1);
}
int main(void) {
    int f = fact(5);
    printf("%d\n", f);
    return 0;
}
