// Nobody looks if a value was found
#include <iostream>
#include <optional>
#include <vector>
std::optional<int> find_even(const std::vector<int> &v) {
    for (int x : v)
        if (x % 2 == 0) return x;
    return std::nullopt; /*CAUSE*/
}
int main() {
    std::cout << find_even({1, 2}).value() << "\n";
    std::optional<int> r = find_even({1, 3});
    std::cout << *r + 1 << "\n";
}
