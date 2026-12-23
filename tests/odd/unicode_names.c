#include <stdio.h>
int main(void) {
    int größe = 3, n = 2;
    const char *s = "日本語 ñ"; /* ümläut */ int after = größe * n;
    /* çççççç */ int x = after + n; x += größe;
    printf("é %s %d %d\n", s, after, x);
    return 0;
}
