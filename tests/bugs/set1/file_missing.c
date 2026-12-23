//
#include <stdio.h>
int main(void) {
    char line[32];
    FILE *f = fopen("no-such-file.txt", "r"); /*CAUSE*/
    fgets(line, sizeof line, f);
    puts(line);
    return 0;
}
