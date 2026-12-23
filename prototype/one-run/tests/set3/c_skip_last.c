// OUT 15
#include <stdio.h>
static int sum(const int *a, int n) {
    int s = 0;
    for (int i = 0; i < n - 1; i++) /*CAUSE*/
        s += a[i];
    return s;
}
int main(void) {
    int a[5] = {1, 2, 3, 4, 5};
    int s = sum(a, 5);
    printf("%d\n", s);
    return 0;
}
