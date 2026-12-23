//
#include <stdio.h>
#include <string.h>
int main(void) {
    char name[8];
    const char *from = "butterscotch";
    strcpy(name, from); /*CAUSE*/
    printf("%s\n", name);
    return 0;
}
