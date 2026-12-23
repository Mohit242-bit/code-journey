// The constructor forgets one member
#include <iostream>
class Counter {
    int step, value;
public:
    explicit Counter(int s) : step(s) {} /*CAUSE*/
    void tick() { value += step; }
    int get() const { return value; }
};
int main() {
    Counter c(2);
    c.tick();
    std::cout << (c.get() > 1000000 ? "big" : "small") << "\n";
}
