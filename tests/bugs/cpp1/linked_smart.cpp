// The search does not stop at the end of the list
#include <iostream>
#include <memory>
#include <string>
struct Node { std::string name; std::unique_ptr<Node> next; };
Node *find(Node *n, const std::string &name) {
    while (n->name != name) n = n->next.get(); /*CAUSE*/
    return n;
}
int main() {
    auto head = std::make_unique<Node>();
    head->name = "ann";
    head->next = std::make_unique<Node>();
    head->next->name = "bob";
    std::cout << find(head.get(), "bob")->name << "\n";
    std::cout << find(head.get(), "eve")->name << "\n";
}
