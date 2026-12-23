//
#include <stdio.h>
#include <stdlib.h>
static int *grid(int rows, int cols) { return calloc(rows * cols, sizeof(int)); }
static void set(int *g, int cols, int r, int c, int v) { g[r * cols + c] = v; }
int main(void) {
    int rows = 2, cols = 5;
    int *g = grid(rows, cols);
    for (int r = 0; r < rows; r++)
        for (int c = 0; c < cols; c++)
            set(g, cols, c, r, 1); /*CAUSE*/
    printf("%d\n", g[0]);
    return 0;
}
