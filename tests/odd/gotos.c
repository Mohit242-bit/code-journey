#include <stdio.h>
int main(void) { int i = 0, s = 0; again: s += i; i++; if (i < 4) goto again; do { s--; } while (s > 3); while (1) { if (s++ > 5) break; } printf("%d\n", s); return 0; }
