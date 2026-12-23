#include <stdio.h>
#define EACH(i, n) for (int i = 0; i < (n); i++)
#define SWAP(a, b) do { int t_ = a; a = b; b = t_; } while (0)
int main(void) { int x = 1, y = 2, s = 0; SWAP(x, y); EACH(i, 4) s += i * x; printf("%d %d %d\n", x, y, s); return 0; }
