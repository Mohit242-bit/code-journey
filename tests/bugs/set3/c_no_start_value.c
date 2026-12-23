//
#include <stdio.h>
static int biggest(const int *a, int n) {
    int best; /*CAUSE*/
    for (int i = 0; i < n; i++)
        if (a[i] > best) best = a[i];
    return best;
}
int main(void) {
    int a[3] = {4, 9, 2};
    printf("%d\n", biggest(a, 3) > 0);
    return 0;
}
