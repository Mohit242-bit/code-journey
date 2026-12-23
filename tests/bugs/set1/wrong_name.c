// OUT 21
#include <stdio.h>
int main(void) {
    int m[2][3] = {{1, 2, 3}, {4, 5, 6}}, s = 0;
    for (int row = 0; row < 2; row++)
        for (int col = 0; col < 3; col++)
            s += m[row][row]; /*CAUSE*/
    printf("%d\n", s);
    return 0;
}
