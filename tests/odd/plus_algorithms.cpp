#include <algorithm>
#include <functional>
#include <iostream>
#include <iterator>
#include <numeric>
#include <string>
#include <vector>
struct P { std::string name; int age; };
int main() {
  std::vector<int> v(10);
  std::iota(v.begin(), v.end(), 1);
  std::transform(v.begin(), v.end(), v.begin(), [](int x) { return x * x % 7; });
  std::sort(v.begin(), v.end(), std::greater<int>());
  v.erase(std::unique(v.begin(), v.end()), v.end());
  std::copy(v.begin(), v.end(), std::ostream_iterator<int>(std::cout, " "));
  std::vector<P> all{{"bob", 30}, {"ann", 25}, {"cid", 30}};
  std::stable_sort(all.begin(), all.end(), [](const P &a, const P &b) { return a.age < b.age; });
  for (auto &p : all) std::cout << p.name << " ";
  auto it = std::find_if(all.begin(), all.end(), [](const P &p) { return p.age > 99; });
  std::cout << (it == all.end() ? "nobody" : it->name) << " " << std::accumulate(v.begin(), v.end(), 0) << "\n";
  int seen = 0;
  std::for_each(v.rbegin(), v.rend(), [&seen](int x) { seen = seen * 10 + x; });
  std::cout << seen << std::binary_search(all.begin(), all.end(), P{"x", 30}, [](const P &a, const P &b) { return a.age < b.age; }) << "\n";
  std::vector<bool> bits(70);
  bits[69] = true;
  std::cout << std::count(bits.begin(), bits.end(), true) << "\n";
  std::reverse(v.begin(), v.end());
  std::swap(v.front(), v.back());
  std::cout << v.front() << *std::max_element(v.begin(), v.end()) << "\n";
}
