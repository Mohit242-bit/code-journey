//
#include <stdio.h>
int main(void) {
    int i = 0;
    while (i < 10) { /*CAUSE*/
        if (i == 5) continue;
        i++;
    }
    printf("%d\n", i);
    return 0;
}
