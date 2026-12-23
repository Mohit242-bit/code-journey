// The iterator is dead after erase()
#include <iostream>
#include <vector>
int main() {
    std::vector<int> v;
    for (int i = 1; i < 4; i++) v.push_back(i);
    for (auto it = v.begin(); it != v.end(); ++it)
        if (*it == 3) v.erase(it); /*CAUSE*/
    std::cout << v.size() << "\n";
}
