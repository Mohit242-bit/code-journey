// OUT -2
#include <stdio.h>
int main(void) {
    int a[3] = {-5, -2, -9};
    int best = 0; /*CAUSE*/
    for (int i = 0; i < 3; i++)
        if (a[i] > best)
            best = a[i];
    printf("%d\n", best);
    return 0;
}
