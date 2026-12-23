// The sum is not set back to 0 | OUT 19
#include <array>
#include <iostream>
using Matrix = std::array<std::array<int, 2>, 2>;
Matrix multiply(const Matrix &a, const Matrix &b) {
    Matrix out{};
    int sum = 0; /*CAUSE*/
    for (int r = 0; r < 2; r++)
        for (int c = 0; c < 2; c++) {
            for (int k = 0; k < 2; k++) sum += a[r][k] * b[k][c];
            out[r][c] = sum;
        }
    return out;
}
int main() {
    Matrix a{{{1, 2}, {3, 4}}}, b{{{1, 1}, {2, 2}}};
    a = multiply(a, b);
    std::cout << a[0][0] + a[0][1] + 9 << "\n";
}
