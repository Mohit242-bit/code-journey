// One line of the data has no number
#include <iostream>
#include <sstream>
#include <string>
int total(const std::string &text) {
    std::istringstream in(text);
    std::string line;
    int sum = 0;
    while (std::getline(in, line)) {
        size_t at = line.find('=');
        std::string number = line.substr(at + 1);
        sum += std::stoi(number);
    }
    return sum;
}
int main() {
    std::string data = "milk=3\nbread=\neggs=4\n"; /*CAUSE*/
    std::cout << total(data) << "\n";
}
