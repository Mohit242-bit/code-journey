// OUT 5
#include <stdio.h>
int main(void) {
    int m[2][2] = {{1, 2}, {2, 3}}, s = 0, last = 0;
    for (int r = 0; r < 2; r++) {
        for (int c = 0; c < 2; c++)
            s += m[r][c]; /*CAUSE*/
        last = s;
    }
    printf("%d\n", last);
    return 0;
}
