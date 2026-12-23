// input: 3 4\nhello world\n2.5\n
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
int main() {
  int a, b;
  std::cin >> a >> b;
  std::string line;
  std::getline(std::cin, line);
  std::getline(std::cin, line);
  double x;
  std::cin >> x;
  std::cout << a + b << "|" << line << "|" << std::fixed << std::setprecision(2) << x << "\n";
  std::ostringstream out;
  out << std::setw(5) << std::setfill('0') << 42 << std::hex << 255;
  std::cout << out.str() << "\n";
  std::istringstream in("a=1;b=2;c");
  for (std::string part; std::getline(in, part, ';');) {
    auto at = part.find('=');
    if (at == std::string::npos) std::cout << part << " has nothing\n";
    else std::cout << part.substr(0, at) << " is " << part.substr(at + 1) << "\n";
  }
  { std::ofstream f("t.txt"); f << "one\ntwo\n"; }
  std::ifstream f("t.txt");
  int n = 0;
  while (std::getline(f, line)) n++;
  std::cout << n << (std::cin >> a ? "more" : "end") << "\n";
  std::cerr << "to the other side\n";
}
