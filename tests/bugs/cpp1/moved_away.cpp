// The pointer was moved into the list and is empty now
#include <iostream>
#include <memory>
#include <string>
#include <vector>
struct User { std::string name; };
int main() {
    std::vector<std::unique_ptr<User>> users;
    auto u = std::make_unique<User>(User{"ann"});
    users.push_back(std::move(u)); /*CAUSE*/
    std::cout << users.size() << "\n";
    std::cout << "added " << u->name << "\n";
}
