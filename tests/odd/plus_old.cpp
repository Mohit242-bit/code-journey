#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <new>
class Text {
  char *p;
 public:
  Text(const char *t = "") : p(new char[std::strlen(t) + 1]) { std::strcpy(p, t); }
  Text(const Text &o) : p(new char[std::strlen(o.p) + 1]) { std::strcpy(p, o.p); }
  Text &operator=(const Text &o) { if (this != &o) { char *q = new char[std::strlen(o.p) + 1]; std::strcpy(q, o.p); delete[] p; p = q; } return *this; }
  ~Text() { delete[] p; }
  const char *get() const { return p; }
};
struct Pool { alignas(16) char room[64]; int used = 0; void *take(int n) { void *p = room + used; used += n; return p; } };
struct Pt { int x, y; Pt(int x, int y) : x(x), y(y) {} };
int main() {
  Text a("hello"), b = a, c;
  c = b; b = "other";
  std::printf("%s %s %s\n", a.get(), b.get(), c.get());
  Pool pool;
  Pt *p = new (pool.take(sizeof(Pt))) Pt(3, 4);
  std::printf("%d\n", p->x * p->y);
  p->~Pt();
  Pt **grid = new Pt *[3];
  for (int i = 0; i < 3; i++) grid[i] = new Pt(i, i * i);
  int sum = 0;
  for (int i = 0; i < 3; i++) { sum += grid[i]->y; delete grid[i]; }
  delete[] grid;
  int *many = new (std::nothrow) int[5]();
  std::printf("%d %d\n", sum, many[4]);
  delete[] many;
  int (Pt::*member) = &Pt::y;
  Pt q(1, 9);
  std::printf("%d\n", q.*member);
}
