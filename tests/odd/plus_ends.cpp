#include <cstdlib>
#include <iostream>
#include <string>
struct A { ~A() { std::cout << "never printed\n"; } };
void last() { std::cout << "last\n"; }
int main() {
  A a;
  std::atexit(last);
  std::string s(100, 'x');
  std::cout << s.size() << "\n";
  std::exit(4);
}
