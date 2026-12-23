// OUT 3
#include <stdio.h>
static int search(const int *a, int n, int x) {
    int lo = 0, hi = n - 1;
    while (lo < hi) { /*CAUSE*/
        int mid = (lo + hi) / 2;
        if (a[mid] == x) return mid;
        if (a[mid] < x) lo = mid + 1; else hi = mid - 1;
    }
    return -1;
}
int main(void) {
    int a[4] = {2, 4, 6, 8};
    printf("%d\n", search(a, 4, 8));
    return 0;
}
