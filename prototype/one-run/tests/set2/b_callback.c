//
#include <stdio.h>
typedef int (*op)(int, int);
static int add(int a, int b) { return a + b; }
static op pick(char c) {
    if (c == '+') return add;
    return NULL; /*CAUSE*/
}
int main(void) {
    op f = pick('*');
    printf("%d\n", f(2, 3));
    return 0;
}
