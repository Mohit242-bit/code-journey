#include <stdio.h>
static long down(long n) { if (n == 0) return 0; return 1 + down(n - 1); }
int main(void) { printf("%ld\n", down(100000)); return 0; }
