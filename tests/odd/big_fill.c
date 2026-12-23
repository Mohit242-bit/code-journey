#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(void) {
    int n = 200000;
    int *a = malloc(n * sizeof *a);
    for (int i = 0; i < n; i += 1000) a[i] = 7;
    memset(a, 0, n * sizeof *a);
    int x = a[100000];
    int *b = calloc(n, sizeof *b);
    int y = b[150000];
    int *c = malloc(n * sizeof *c);
    memcpy(c, a, n * sizeof *c);
    int z = c[199000];
    printf("%d %d %d\n", x, y, z);
    free(a); free(b); free(c);
    return 0;
}
