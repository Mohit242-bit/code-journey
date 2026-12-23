#include <functional>
#include <iostream>
#include <map>
#include <string>
#include <vector>
using Op = std::function<int(int, int)>;
std::function<int()> counter() { int n = 0; return [n]() mutable { return ++n; }; }
struct Button { std::vector<std::function<void(const std::string &)>> on; void click() { for (auto &f : on) f("click"); } };
int fib(int n, std::map<int, int> &known) {
  if (n < 2) return n;
  auto it = known.find(n);
  if (it != known.end()) return it->second;
  return known[n] = fib(n - 1, known) + fib(n - 2, known);
}
int main() {
  std::map<std::string, Op> ops{{"+", [](int a, int b) { return a + b; }}, {"*", std::multiplies<int>()}};
  for (auto &[name, op] : ops) std::cout << name << op(3, 4) << " ";
  auto c = counter();
  c(); c();
  std::cout << c() << "\n";
  Button b;
  int clicks = 0;
  b.on.push_back([&](const std::string &t) { clicks++; std::cout << t << "\n"; });
  b.click(); b.click();
  std::map<int, int> known;
  std::cout << clicks << fib(30, known) << "\n";
  std::function<int(int)> down = [&](int n) { return n ? down(n - 1) : 42; };
  std::cout << down(5) << std::bind(ops["+"], 1, std::placeholders::_1)(9) << "\n";
}
