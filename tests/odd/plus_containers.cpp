#include <array>
#include <deque>
#include <forward_list>
#include <iostream>
#include <list>
#include <map>
#include <optional>
#include <queue>
#include <set>
#include <stack>
#include <string>
#include <string_view>
#include <unordered_map>
#include <unordered_set>
#include <variant>
#include <vector>
int main() {
  std::map<std::string, std::vector<int>> index;
  for (int i = 0; i < 12; i++) index[i % 3 ? "x" : "y"].push_back(i);
  index.erase("x");
  std::set<int> s{5, 1, 3};
  s.insert(1); s.erase(5);
  std::unordered_map<int, std::string> u;
  for (int i = 0; i < 40; i++) u[i] = std::to_string(i);
  std::unordered_set<std::string> us{"a", "b", "a"};
  std::deque<int> d;
  for (int i = 0; i < 200; i++) { d.push_front(i); if (i % 2) d.pop_back(); }
  std::list<int> l{3, 1, 2};
  l.sort(); l.push_front(0); l.remove(2); l.reverse();
  std::forward_list<int> f{1, 2, 3};
  f.pop_front();
  std::priority_queue<int> q;
  for (int x : {3, 9, 4}) q.push(x);
  std::stack<char> st;
  for (char c : std::string("abc")) st.push(c);
  std::multimap<int, char> mm{{1, 'a'}, {1, 'b'}};
  std::optional<int> none, some = 4;
  std::variant<int, std::string> var = "text";
  std::string_view view = "hello world";
  std::array<int, 3> arr{1, 2, 3};
  std::cout << index.size() << s.size() << u[33] << us.size() << d.size() << d.front() << l.front() << f.front() << q.top() << st.top() << mm.count(1) << none.value_or(8) << *some << std::get<std::string>(var) << view.substr(6) << arr.back() << "\n";
  for (auto it = s.begin(); it != s.end(); ++it) std::cout << *it;
  for (int x : l) std::cout << x;
  std::cout << "\n";
}
