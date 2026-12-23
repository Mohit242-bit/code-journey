//
#include <stdio.h>
static char *hello(void) {
    char b[16] = "hello";
    char *p = b;
    return p; /*CAUSE*/
}
int main(void) {
    char *s = hello();
    printf("%c\n", s[0]);
    return 0;
}
