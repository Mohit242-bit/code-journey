#include <algorithm>
#include <iostream>
#include <random>
#include <string>
#include <vector>
class Life {
  std::vector<std::string> cells;
  int around(int r, int c) const {
    int n = 0;
    for (int y = std::max(0, r - 1); y <= std::min((int)cells.size() - 1, r + 1); y++)
      for (int x = std::max(0, c - 1); x <= std::min((int)cells[0].size() - 1, c + 1); x++)
        if ((y != r || x != c) && cells[y][x] == '#') n++;
    return n;
  }
 public:
  explicit Life(std::vector<std::string> start) : cells(std::move(start)) {}
  void step() {
    auto next = cells;
    for (size_t r = 0; r < cells.size(); r++)
      for (size_t c = 0; c < cells[r].size(); c++) {
        int n = around(r, c);
        next[r][c] = n == 3 || (n == 2 && cells[r][c] == '#') ? '#' : '.';
      }
    cells.swap(next);
  }
  friend std::ostream &operator<<(std::ostream &o, const Life &l) { for (auto &r : l.cells) o << r << "\n"; return o; }
};
int main() {
  Life l({".....", "..#..", "..#..", "..#..", "....."});
  l.step();
  std::cout << l;
  std::mt19937 dice(42);
  int a = 0;
  for (int i = 0; i < 5; i++) a += dice() % 6;
  std::cout << a << "\n";
}
