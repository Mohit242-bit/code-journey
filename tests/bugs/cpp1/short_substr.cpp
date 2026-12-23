// The line is shorter than the program thinks
#include <iostream>
#include <string>
#include <vector>
std::string extension(const std::string &name) {
    size_t dot = name.find('.');
    return name.substr(dot + 1, 3);
}
std::string year(const std::string &date) { return date.substr(6, 4); }
int main() {
    std::vector<std::string> dates{"01.02.2024", "3.4"}; /*CAUSE*/
    std::cout << extension("a.txt") << "\n";
    for (const auto &d : dates) std::cout << year(d) << "\n";
}
