#include <stdio.h>
#include <setjmp.h>
static jmp_buf points[5];
static int walk(int n) {
    int mine = n;
    if (n == 1) { int r = setjmp(points[1]); if (r) { printf("landed in %d\n", mine); return 100; } }
    if (n == 4) longjmp(points[1], 1);
    int below = walk(n + 1);
    printf("level %d got %d\n", mine, below);
    return below + 1;
}
int main(void) { int total = walk(0); printf("%d\n", total); return 0; }
