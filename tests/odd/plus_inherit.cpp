#include <iostream>
#include <memory>
#include <string>
#include <vector>
struct Named { std::string name; virtual ~Named() = default; };
struct Shape { virtual double area() const = 0; virtual ~Shape() { std::cout << "~Shape "; } };
struct Rect : Shape, Named { double w, h; Rect(double w, double h) : w(w), h(h) { name = "rect"; } double area() const override { return w * h; } };
struct Square final : Rect { explicit Square(double a) : Rect(a, a) { name = "square"; } };
struct A { int a = 1; virtual ~A() = default; };
struct B : virtual A { int b = 2; };
struct C : virtual A { int c = 3; };
struct D : B, C { int d = 4; int all() const { return a + b + c + d; } };
int main() {
  std::vector<std::unique_ptr<Shape>> all;
  all.push_back(std::make_unique<Rect>(2, 3));
  all.push_back(std::make_unique<Square>(4));
  double sum = 0;
  for (const auto &s : all) {
    sum += s->area();
    if (auto *n = dynamic_cast<Named *>(s.get())) std::cout << n->name << " ";
  }
  std::cout << sum << "\n";
  D d;
  std::cout << d.all() << "\n";
}
