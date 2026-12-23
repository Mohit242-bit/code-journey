// The discount is a whole number, so it is lost | OUT 90
#include <iostream>
#include <string>
#include <vector>
class Cart {
    std::vector<double> prices;
    double factor = 1;
public:
    void add(double p) { prices.push_back(p); }
    void discount(int percent) { factor = 1 - percent / 100; /*CAUSE*/ }
    double total() const {
        double sum = 0;
        for (double p : prices) sum += p;
        return sum * factor;
    }
};
int main() {
    Cart c;
    c.add(60);
    c.add(40);
    c.discount(10);
    std::cout << c.total() << "\n";
}
