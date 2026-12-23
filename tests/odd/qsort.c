#include <stdio.h>
#include <stdlib.h>
static int cmp(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }
int main(void) { int a[] = {4, 1, 3}; qsort(a, 3, sizeof a[0], cmp); printf("%d %d %d\n", a[0], a[1], a[2]); return 0; }
