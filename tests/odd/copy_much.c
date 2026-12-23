#include <stdio.h>
#include <string.h>
static char a[65536], b[65536];
int main(void) { long s = 0; for (int i = 0; i < 2300; i++) { a[i] = (char)i; memcpy(b, a, sizeof b); s += b[i]; } printf("%ld\n", s); return 0; }
