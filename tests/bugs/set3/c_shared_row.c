// OUT 0
#include <stdio.h>
#include <stdlib.h>
int main(void) {
    int *rows[2];
    int *one = calloc(3, sizeof *one);
    for (int i = 0; i < 2; i++)
        rows[i] = one; /*CAUSE*/
    rows[0][1] = 9;
    int v = rows[1][1];
    printf("%d\n", v);
    return 0;
}
