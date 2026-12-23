// args: one two
#include <iostream>
#include <string>
#include <vector>
struct Log { std::string text; Log() : text("log") { std::cout << "before main\n"; } ~Log() { std::cout << "after main " << text << "\n"; } } log_;
std::vector<int> table = [] { std::vector<int> t; for (int i = 0; i < 5; i++) t.push_back(i * i); return t; }();
const std::string names[] = {"a", "bb"};
namespace shop { namespace inner { int price = 3; int twice(int x) { return 2 * x; } } using inner::twice; }
int next() { static int n = [] { std::cout << "once\n"; return 10; }(); return n++; }
enum class Color : unsigned char { red, green = 5 };
union U { int i; float f; };
int main(int argc, char **argv) {
  std::vector<std::string> args(argv + 1, argv + argc);
  std::cout << args.size() << args[1] << table[4] << names[1] << shop::twice(shop::inner::price) << next() << next() << int(Color::green) << "\n";
  U u; u.f = 1.0f;
  auto f = [x = 1'000]() mutable { return x += 1; };
  f();
  std::cout << f() << (u.f > 0) << R"(raw "text" { )" << 0b101 << "\n";
  std::cout << "last" << std::endl;
  return 3;
}
