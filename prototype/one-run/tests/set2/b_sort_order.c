// OUT 1
#include <stdio.h>
static void sort(int *a, int n) {
    for (int i = 0; i < n; i++)
        for (int j = 0; j < n - 1; j++)
            if (a[j] < a[j + 1]) { /*CAUSE*/
                int t = a[j];
                a[j] = a[j + 1];
                a[j + 1] = t;
            }
}
int main(void) {
    int a[3] = {3, 1, 2};
    sort(a, 3);
    printf("%d\n", a[0]);
    return 0;
}
