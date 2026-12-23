// Rows and columns are mixed up
#include <iostream>
#include <vector>
class Grid {
    int rows, columns;
    std::vector<std::vector<int>> cells;
public:
    Grid(int r, int c) : rows(r), columns(c), cells(c, std::vector<int>(r)) {} /*CAUSE*/
    void fill() {
        for (int r = 0; r < rows; r++)
            for (int c = 0; c < columns; c++) cells[r][c] = r * c;
    }
    int at(int r, int c) const { return cells[r][c]; }
};
int main() {
    Grid g(3, 2);
    g.fill();
    std::cout << g.at(2, 1) << "\n";
}
