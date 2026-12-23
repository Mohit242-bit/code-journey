#include <stdio.h>
int main() { int a[] = {3,1,2}; int s = 0; for (int i = 0; i < 3; i++) s += a[i]; printf("%d", s); return 0; }