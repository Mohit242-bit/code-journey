#include <compare>
#include <iostream>
#include <string>
class Big {
  std::string d;
 public:
  Big(int n = 0) : d(std::to_string(n)) {}
  Big &operator+=(const Big &o) {
    std::string r;
    int carry = 0;
    for (int i = d.size() - 1, k = o.d.size() - 1; i >= 0 || k >= 0 || carry; i--, k--) {
      int s = carry + (i >= 0 ? d[i] - '0' : 0) + (k >= 0 ? o.d[k] - '0' : 0);
      r.insert(r.begin(), char('0' + s % 10));
      carry = s / 10;
    }
    d = r;
    return *this;
  }
  friend Big operator+(Big a, const Big &b) { return a += b; }
  friend std::ostream &operator<<(std::ostream &o, const Big &b) { return o << b.d; }
  bool operator==(const Big &) const = default;
};
struct V { int x, y; auto operator<=>(const V &) const = default; V operator-() const { return {-x, -y}; } int operator()(int k) const { return x * k + y; } explicit operator bool() const { return x || y; } int &operator[](int i) { return i ? y : x; } };
struct Count { static int made; Count() { made++; } Count(const Count &) { made++; } Count(Count &&) noexcept {} ~Count() {} };
int Count::made = 0;
Count make() { Count c; return c; }
int main() {
  Big a = 1, b = 1;
  for (int i = 0; i < 90; i++) { Big c = a + b; a = b; b = c; }
  std::cout << b << (b == b) << "\n";
  V v{1, 2}, w = -v;
  w[1]++;
  std::cout << (v > w) << v(10) << w.x << w.y << (V{} ? "yes" : "no") << "\n";
  Count c = make(), d = c, e = std::move(d);
  std::cout << Count::made << "\n";
}
