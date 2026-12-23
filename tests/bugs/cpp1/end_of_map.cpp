// The name is not in the map, and nobody checks it
#include <iostream>
#include <map>
#include <string>
std::map<std::string, int> load() {
    std::map<std::string, int> m;
    m["anna"] = 30;
    m["ben"] = 25;
    m["Carl"] = 41; /*CAUSE*/
    return m;
}
int age(const std::map<std::string, int> &m, const std::string &who) { return m.at(who); }
int main() {
    auto people = load();
    std::cout << age(people, "ben") << "\n";
    std::cout << age(people, "carl") << "\n";
}
