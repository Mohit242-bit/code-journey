//
#include <stdio.h>
int main(void) {
    int a[5] = {1, 2, 3, 4, 5}, s = 0;
    for (int i = 0; i <= 5; i++) /*CAUSE*/
        s += a[i];
    printf("%d\n", s);
    return 0;
}
