// OUT 110
#include <stdio.h>
static int with_tax(int price) {
    return price - price / 10; /*CAUSE*/
}
int main(void) {
    int total = with_tax(100);
    printf("%d\n", total);
    return 0;
}
