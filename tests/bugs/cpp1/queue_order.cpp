// The queue gives the biggest number first | OUT 1
#include <iostream>
#include <queue>
#include <vector>
struct Later { bool operator()(int a, int b) const { return a < b; } }; /*CAUSE*/
int main() {
    std::priority_queue<int, std::vector<int>, Later> q;
    for (int x : {5, 1, 8}) q.push(x);
    std::cout << q.top() << "\n";
}
