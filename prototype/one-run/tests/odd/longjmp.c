#include <setjmp.h>
#include <stdio.h>
static jmp_buf b;
static void deep(int n) { if (n == 0) longjmp(b, 7); deep(n - 1); }
int main(void) { int r = setjmp(b); if (r == 0) deep(5); printf("back with %d\n", r); return 0; }
