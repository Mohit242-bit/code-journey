//
#include <stdio.h>
struct bill { int amount, paid; };
int main(void) {
    struct bill b[3] = {{100, 0}, {200, 0}, {300, 0}};
    int sum = 0;
    int count = 0; /*CAUSE*/
    for (int i = 0; i < 3; i++)
        if (b[i].paid) { sum += b[i].amount; count++; }
    printf("%d\n", sum / count);
    return 0;
}
