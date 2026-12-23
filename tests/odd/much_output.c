#include <stdio.h>
int main(void) { for (int i = 0; i < 60000; i++) printf("line %d with some text to make it a bit longer, so this becomes several megabytes of output in total\n", i); return 0; }
