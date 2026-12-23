#include <iostream>
#include <map>
#include <stdexcept>
#include <string>
#include <vector>
struct Guard { const char *n; explicit Guard(const char *n) : n(n) { std::cout << "in " << n << "\n"; } ~Guard() { std::cout << "out " << n << "\n"; } };
struct MyError : std::runtime_error { int code; MyError(int c, const std::string &t) : std::runtime_error(t), code(c) {} };
int deep(int n) {
  Guard g("deep");
  if (n == 0) throw MyError(7, "too deep");
  return deep(n - 1) + 1;
}
int number(const std::string &t) {
  try { return std::stoi(t); } catch (const std::invalid_argument &) { return -1; }
}
int main() {
  try { deep(2); } catch (const MyError &e) { std::cout << e.what() << " " << e.code << "\n"; }
  std::cout << number("12") << number("x") << "\n";
  std::map<std::string, int> m{{"a", 1}};
  for (std::string k : {"a", "b"}) {
    try { std::cout << m.at(k) << "\n"; } catch (std::out_of_range &) { std::cout << "no " << k << "\n"; }
  }
  try {
    try { throw 5; } catch (int n) { std::cout << "int " << n << "\n"; throw; }
  } catch (...) { std::cout << "again\n"; }
  try { std::vector<int> v; v.at(3) = 1; } catch (const std::exception &e) { std::cout << "vector\n"; }
}
