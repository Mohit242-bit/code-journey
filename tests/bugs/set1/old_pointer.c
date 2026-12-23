//
#include <stdio.h>
#include <stdlib.h>
int main(void) {
    int *a = malloc(4 * sizeof *a);
    int *first = a;
    *first = 7;
    a = realloc(a, 4000 * sizeof *a); /*CAUSE*/
    printf("%d %d\n", *first, a[0]);
    return 0;
}
