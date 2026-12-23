//
#include <stdio.h>
static int table[16];
static int hash(const char *s) {
    unsigned h = 0;
    while (*s) h = h * 131 + (unsigned)*s++;
    return (int)h % 16; /*CAUSE*/
}
int main(void) {
    int h = hash("delhi");
    table[h]++;
    printf("%d\n", table[h]);
    return 0;
}
