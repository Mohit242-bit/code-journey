// The loop goes one round too far, and the number does not fit | OUT 479001600
#include <iostream>
#include <numeric>
#include <vector>
int factorial(int n) {
    std::vector<int> all(n + 1); /*CAUSE*/
    std::iota(all.begin(), all.end(), 1);
    return std::accumulate(all.begin(), all.end(), 1, [](int a, int b) { return a * b; });
}
int main() {
    std::cout << factorial(12) << "\n";
}
