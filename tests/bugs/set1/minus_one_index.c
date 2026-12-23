//
#include <stdio.h>
static int find(const int *a, int n, int x) {
    for (int i = 0; i < n; i++)
        if (a[i] == x) return i;
    return -1; /*CAUSE*/
}
int main(void) {
    int a[4] = {5, 6, 7, 8};
    int at = find(a, 4, 9);
    printf("%d\n", a[at]);
    return 0;
}
