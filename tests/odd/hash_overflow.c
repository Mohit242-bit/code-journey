#include <stdio.h>
static int hash(const char *s) { int h = 0; while (*s) h = h * 31 + *s++; return h; }
int main(void) { printf("%d\n", hash("a much longer text than before")); return 0; }
