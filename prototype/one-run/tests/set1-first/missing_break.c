// OUT 50
#include <stdio.h>
int main(void) {
    int kind = 1, price = 0;
    switch (kind) {
    case 1: price = 50;
    case 2: price = 80; /*CAUSE*/
        break;
    default: price = 10;
    }
    printf("%d\n", price);
    return 0;
}
