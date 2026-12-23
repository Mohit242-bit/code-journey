//
#include <stdlib.h>
#include <string.h>
struct u { char *name; };
static void clear(struct u *x) {
    free(x->name); /*CAUSE*/
}
int main(void) {
    struct u x = {malloc(8)};
    strcpy(x.name, "asha");
    clear(&x);
    free(x.name);
    return 0;
}
