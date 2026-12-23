// OUT 42
#include <stdio.h>
static int number(const char *s) {
    int n = 0;
    while (*s >= '0' && *s <= '9')
        n = n * 10 + *s++; /*CAUSE*/
    return n;
}
int main(void) {
    int n = number("42");
    printf("%d\n", n);
    return 0;
}
