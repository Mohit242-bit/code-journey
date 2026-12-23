// IN 7
#include <stdio.h>
int main(void) {
    int n = 0;
    if (scanf("%d", &n) != 1) return 1;
    int left = n - 7; /*CAUSE*/
    printf("%d\n", 10 / left);
    return 0;
}
