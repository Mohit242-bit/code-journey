#include <stdio.h>
#include <sys/wait.h>
#include <unistd.h>
int main(void) { int x = 1; pid_t p = fork(); if (p == 0) { for (int i = 0; i < 50; i++) x += i; _exit(x & 1); } wait(0); x = 5; printf("parent %d\n", x); return 0; }
