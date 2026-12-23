#include <stdio.h>
#include <unistd.h>
int main(void) { printf("text\n"); fflush(stdout); _exit(4); }
