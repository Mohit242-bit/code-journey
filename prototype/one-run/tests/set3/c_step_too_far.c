//
#include <stdio.h>
int main(void) {
    int days[7] = {1, 1, 1, 1, 1, 1, 1}, s = 0;
    int i = 0;
    while (i < 7) {
        s += days[i];
        i += 2;
        s += days[i - 1 + 1]; /*CAUSE*/
    }
    printf("%d\n", s);
    return 0;
}
