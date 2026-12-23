//
#include <stdio.h>
#define HALF(v) ((v) / 2)
#define PART(total, n) ((total) / (n))
int main(void) {
    int people = 1;
    int groups = HALF(people); /*CAUSE*/
    int each = PART(10, groups);
    printf("%d\n", each);
    return 0;
}
