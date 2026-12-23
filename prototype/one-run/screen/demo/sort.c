#include <stdio.h>

static void sort(int *a, int n)
{
    for (int i = 0; i < n - 1; i++) {
        for (int j = 0; j < n - 1 - i; j++) {
            if (a[j] > a[j + 1]) {
                int t = a[j];
                a[j] = a[j + 1];
                a[j + 1] = t;
            }
        }
    }
}

int main(void)
{
    int marks[5] = {62, 35, 90, 48, 17};
    sort(marks, 5);
    for (int i = 0; i < 5; i++)
        printf("%d ", marks[i]);
    printf("\n");
    return 0;
}
