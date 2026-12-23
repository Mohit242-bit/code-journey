//
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(void) {
    const char *s = "kolkata";
    char *c = malloc(strlen(s)); /*CAUSE*/
    strcpy(c, s);
    puts(c);
    free(c);
    return 0;
}
