// [ ] makes a new entry with 0 when the key does not exist | OUT 7
#include <iostream>
#include <map>
#include <string>
int main() {
    std::map<std::string, int> price;
    price["milk"] = 3;
    price["bread"] = 4;
    int sum = price["milk"] + price["bred"]; /*CAUSE*/
    std::cout << sum << "\n";
}
