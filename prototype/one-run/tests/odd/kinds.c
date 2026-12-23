#include <stdio.h>
#include <stdbool.h>
#include <stdint.h>
enum color { RED, GREEN = 5, BLUE }; union u { int i; float f; }; struct bits { unsigned a : 3, b : 5; };
int main(void) { enum color c = BLUE; union u u; u.f = 1.0f; struct bits b = {0}; b.a = 5; b.b = 9; bool ok = true; uint8_t small = 200; int64_t big = -5000000000; float f = 0.1f; double d = 2.25; char ch = 'x'; long double ld = 1.5L; int vla_n = 3; int v[vla_n]; for (int i = 0; i < vla_n; i++) v[i] = i * i; printf("%d %d %d %d %d %ld %.2f %.2f %c %.1Lf %d\n", c, u.i, b.a, ok, small, big, f, d, ch, ld, v[2]); return 0; }
