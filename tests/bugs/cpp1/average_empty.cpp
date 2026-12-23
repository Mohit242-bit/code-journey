// The average of a list that a filter made empty
#include <iostream>
#include <vector>
std::vector<int> above(const std::vector<int> &v, int limit) {
    std::vector<int> out;
    for (int x : v)
        if (x > limit) out.push_back(x);
    return out;
}
int average(const std::vector<int> &v) {
    int sum = 0;
    for (int x : v) sum += x;
    return sum / (int)v.size();
}
int main() {
    std::vector<int> marks{4, 7, 9};
    int limit = 10; /*CAUSE*/
    std::cout << average(marks) << " " << average(above(marks, limit)) << "\n";
}
