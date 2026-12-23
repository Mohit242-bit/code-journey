// push_back() moves the list to another place. The reference still points to the old one
#include <iostream>
#include <vector>
int main() {
    std::vector<int> v{1, 2, 3};
    int &first = v[0];
    for (int i = 0; i < 10; i++)
        v.push_back(i); /*CAUSE*/
    std::cout << first << "\n";
}
