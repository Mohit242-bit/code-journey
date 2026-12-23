// The comparison is the wrong way round | OUT ann
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>
struct Player { std::string name; int points; };
bool better(const Player &a, const Player &b) {
    return a.points < b.points; /*CAUSE*/
}
int main() {
    std::vector<Player> all{{"bob", 10}, {"ann", 30}, {"eve", 20}};
    std::sort(all.begin(), all.end(), better);
    std::cout << all[0].name << "\n";
}
