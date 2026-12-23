#include <stdio.h>
#include <unistd.h>
int main(void) { printf("a\n"); fclose(stdout); fprintf(stderr, "still here\n"); return 0; }
