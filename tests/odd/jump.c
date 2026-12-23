#include <stdio.h>
#include <setjmp.h>
static jmp_buf top;
static int depth;
static void dive(int n) { int here = n * 2; depth++; if (n == 0) longjmp(top, 5); dive(n - 1); printf("never %d\n", here); }
static int again(int n) {
    volatile int count = 0;
    jmp_buf j;
    int r = setjmp(j);
    count++;
    if (n == 3 && r < 3) longjmp(j, r + 1);
    if (n > 0) return again(n - 1) + count;
    return count;
}
int main(void) {
    int r = setjmp(top);
    if (r == 0) dive(4);
    printf("back with %d at depth %d\n", r, depth);
    int k = again(4);
    printf("%d\n", k);
    return 0;
}
