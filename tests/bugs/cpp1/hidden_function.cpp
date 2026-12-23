// speak() is not virtual, so the base class answers | OUT 7
#include <iostream>
struct Animal {
    int legs() const { return 0; } /*CAUSE*/
    virtual ~Animal() = default;
};
struct Dog : Animal { int legs() const { return 4; } };
int count(const Animal &a) { return a.legs() + 3; }
int main() {
    Dog d;
    std::cout << count(d) << "\n";
}
