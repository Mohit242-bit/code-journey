#include <signal.h>
#include <stdio.h>
static volatile int hits;
static void on(int s) { hits += s; }
int main(void) { signal(SIGUSR1, on); raise(SIGUSR1); raise(SIGUSR1); printf("%d\n", hits); return 0; }
