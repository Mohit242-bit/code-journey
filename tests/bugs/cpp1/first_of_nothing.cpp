// The biggest number of an empty list
#include <algorithm>
#include <iostream>
#include <vector>
struct Room { int number; std::vector<int> guests; };
int oldest(const Room &r) { return *std::max_element(r.guests.begin(), r.guests.end()); }
int main() {
    std::vector<Room> hotel;
    hotel.push_back({1, {30, 41}});
    hotel.push_back({2, {}}); /*CAUSE*/
    for (const Room &r : hotel) std::cout << oldest(r) << "\n";
}
