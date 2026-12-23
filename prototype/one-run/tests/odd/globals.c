#include <stdio.h>
int total = 3; static double rate = 1.5; const char *title = "bill";
static int counter(void) { static int n = 10; return ++n; }
int main(void) { total += counter(); total += counter(); rate *= 2; title = "new"; printf("%d %.1f %s\n", total, rate, title); return 0; }
