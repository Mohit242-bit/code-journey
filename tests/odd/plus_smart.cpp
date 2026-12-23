#include <functional>
#include <iostream>
#include <memory>
#include <string>
#include <vector>
struct Node { int v; std::shared_ptr<Node> next; std::weak_ptr<Node> back; ~Node() { std::cout << "~" << v << " "; } };
struct Tree { int v; std::unique_ptr<Tree> left, right; void add(int x) { auto &p = x < v ? left : right; if (p) p->add(x); else p = std::make_unique<Tree>(Tree{x, nullptr, nullptr}); } int sum() const { return v + (left ? left->sum() : 0) + (right ? right->sum() : 0); } };
struct File { std::string n; std::function<void(File *)> close; };
int main() {
  auto a = std::make_shared<Node>(), b = std::make_shared<Node>();
  a->v = 1; b->v = 2; a->next = b; b->back = a;
  std::cout << a.use_count() << b.use_count() << b->back.lock()->v << "\n";
  a.reset();
  std::cout << b->back.expired() << "\n";
  Tree t{5, nullptr, nullptr};
  for (int x : {3, 8, 1, 4}) t.add(x);
  std::cout << t.sum() << "\n";
  std::unique_ptr<int[]> many(new int[4]{1, 2, 3, 4});
  std::unique_ptr<File, void (*)(File *)> f(new File{"f", nullptr}, [](File *p) { std::cout << "close " << p->n << "\n"; delete p; });
  auto moved = std::move(f);
  std::cout << (f ? "full" : "empty") << many[3] << moved->n << "\n";
}
