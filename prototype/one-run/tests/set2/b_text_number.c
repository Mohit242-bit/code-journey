//
#include <stdio.h>
#include <stdlib.h>
int main(void) {
    char text[] = "x12";
    int n = atoi(text); /*CAUSE*/
    int r = 100 / n;
    printf("%d\n", r);
    return 0;
}
