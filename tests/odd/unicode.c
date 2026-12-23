#include <stdio.h>
#include <string.h>
int main(void) { char s[] = "पुणे <b>&\"x\"</b>"; char bad[4] = {(char)0xff, (char)0xfe, 0, 0}; printf("%zu %s %d\n", strlen(s), s, bad[0]); return 0; }
