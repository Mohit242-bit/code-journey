// OUT 15.0
#include <stdio.h>
static double percent(double part, double whole) {
    return part / whole; /*CAUSE*/
}
int main(void) {
    double p = percent(15, 100);
    printf("%.1f\n", p);
    return 0;
}
