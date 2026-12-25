#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
static int half(int n) { return n / 2; }
static std::string label(int n)
{
    std::ostringstream out;
    out << "[" << std::setw(4) << n << "]";
    return out.str();
}
int main()
{
    int a = 31, b = 44;
    std::cout << 11 << 22 << a << 33 << b << half(b) << 55 << "\n";
    std::cout << std::setw(6) << half(a) << std::boolalpha << (a > b) << std::endl;
    std::string s = label(77);
    std::cout << s << "\n" << label(88) << "\n";
    s += "more";
    std::cout << s;
    double d = a / 2.0;
    std::cout << " " << d << "\n";
    return 0;
}
