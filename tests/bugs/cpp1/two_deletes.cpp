// Two owners delete the same object
#include <iostream>
#include <vector>
struct Item { int price; };
struct Basket {
    std::vector<Item *> items;
    ~Basket() { for (Item *i : items) delete i; }
};
int main() {
    Item *milk = new Item{3};
    Basket a, b;
    a.items.push_back(milk);
    b.items.push_back(milk); /*CAUSE*/
    std::cout << a.items[0]->price + b.items[0]->price << "\n";
}
