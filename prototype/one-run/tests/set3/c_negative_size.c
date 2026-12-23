//
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(void) {
    const char *text = "key";
    const char *eq = strchr(text, '=');
    int len = eq ? (int)(eq - text) : -1; /*CAUSE*/
    char *k = malloc(16);
    memcpy(k, text, len);
    printf("%.*s\n", len, k);
    return 0;
}
