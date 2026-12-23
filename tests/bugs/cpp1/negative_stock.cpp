// The order is bigger than the stock
#include <iostream>
#include <map>
#include <stdexcept>
#include <string>
class Store {
    std::map<std::string, int> stock;
public:
    void put(const std::string &what, int n) { stock[what] = n; } /*CAUSE*/
    void take(const std::string &what, int n) {
        int left = stock[what] - n;
        if (left < 0) throw std::runtime_error("not enough " + what);
        stock[what] = left;
    }
};
int main() {
    Store s;
    s.put("milk", 5);
    s.put("milk", 2);
    s.take("milk", 1);
    s.take("milk", 4);
    std::cout << "ok\n";
}
