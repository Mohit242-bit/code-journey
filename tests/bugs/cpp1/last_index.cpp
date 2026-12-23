// size() - 1 of an empty list is a gigantic number
#include <iostream>
#include <string>
#include <vector>
void show(const std::vector<std::string> &names) {
    for (size_t i = 0; i < names.size() - 1; i++) /*CAUSE*/
        std::cout << names[i] << ", ";
    std::cout << names.back() << "\n";
}
int main() {
    show({"ann", "bob"});
    show({});
}
