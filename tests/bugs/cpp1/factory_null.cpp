// No shape has this name, so the factory gives back nothing
#include <iostream>
#include <memory>
#include <string>
#include <vector>
struct Shape { virtual ~Shape() = default; virtual double area() const = 0; };
struct Circle : Shape { double area() const override { return 3; } };
struct Square : Shape { double area() const override { return 4; } };
std::unique_ptr<Shape> make(const std::string &name) {
    if (name == "circle") return std::make_unique<Circle>();
    if (name == "square") return std::make_unique<Square>();
    return nullptr; /*CAUSE*/
}
int main() {
    std::vector<std::unique_ptr<Shape>> all;
    for (const char *n : {"circle", "sqare"}) all.push_back(make(n));
    double sum = 0;
    for (auto &s : all) sum += s->area();
    std::cout << sum << "\n";
}
