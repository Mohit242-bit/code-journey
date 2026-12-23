// OUT 37.0
#include <stdio.h>
static double celsius(double f) {
    return 5 / 9 * (f - 32); /*CAUSE*/
}
int main(void) {
    double c = celsius(98.6);
    printf("%.1f\n", c);
    return 0;
}
