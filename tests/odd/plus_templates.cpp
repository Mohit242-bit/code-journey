#include <array>
#include <iostream>
#include <string>
#include <tuple>
#include <type_traits>
#include <utility>
template <typename T, int N> class Ring {
  std::array<T, N> data{};
  int at = 0, count = 0;
 public:
  void put(T x) { data[(at + count) % N] = std::move(x); if (count < N) count++; else at = (at + 1) % N; }
  T total() const { T t{}; for (int i = 0; i < count; i++) t += data[(at + i) % N]; return t; }
};
template <typename... A> auto add(A... a) { return (a + ...); }
template <int N> constexpr int fact() { if constexpr (N <= 1) return 1; else return N * fact<N - 1>(); }
template <typename T> std::string kind(T) { return std::is_integral_v<T> ? "whole" : "other"; }
int main() {
  Ring<int, 3> r;
  for (int i = 1; i <= 5; i++) r.put(i);
  Ring<std::string, 2> s;
  s.put("a"); s.put("b"); s.put("c");
  std::cout << r.total() << s.total() << add(1, 2, 3) << add(1.5, 2) << fact<5>() << kind(3) << kind(3.0) << "\n";
  auto [a, b, c] = std::make_tuple(1, 'x', 2.5);
  std::cout << a << b << c << "\n";
}
