// OUT 3
#include <stdio.h>
#include <ctype.h>
static int words(const char *s) {
    int n = 0;
    for (; *s; s++)
        if (*s == ' ') n++; /*CAUSE*/
    return n + 1;
}
int main(void) {
    int n = words("one  two three");
    printf("%d\n", n);
    return 0;
}
