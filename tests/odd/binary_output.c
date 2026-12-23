#include <stdio.h>
int main(void) { char b[256]; for (int i = 0; i < 256; i++) b[i] = i; fwrite(b, 1, 256, stdout); printf("\033[31mred\033[0m\n"); return 0; }
