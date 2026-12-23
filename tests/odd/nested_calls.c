#include <stdio.h>
static int twice(int x) { return 2 * x; }
static int add(int a, int b) { return a + b; }
static int pick(int a) { return a > 3 ? twice(a) : add(a, twice(a)); }
int main(void) { int r = add(twice(pick(2)), pick(add(1, twice(2)))); printf("%d %d\n", r, add(add(1, 2), add(3, 4))); if (pick(1) > 2 && twice(1) == 2 || add(0, 0)) puts("yes"); return 0; }
