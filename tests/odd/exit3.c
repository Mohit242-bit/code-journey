#include <stdio.h>
#include <stdlib.h>
static void bye(void) { puts("bye"); }
static void leave(int n) { if (n == 2) exit(3); leave(n + 1); }
int main(void) { atexit(bye); leave(0); return 0; }
