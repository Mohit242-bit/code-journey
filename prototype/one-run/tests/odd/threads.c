#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
static int *shared;
static void *worker(void *x) { long n = (long)x; for (int i = 0; i < 100; i++) n += i; if ((long)x == 2) shared = NULL; return (void *)n; }
int main(void) { pthread_t t[4]; shared = malloc(4); *shared = 1; for (long i = 0; i < 4; i++) pthread_create(&t[i], 0, worker, (void *)i); for (int i = 0; i < 4; i++) pthread_join(t[i], 0); printf("%d\n", *shared); }
