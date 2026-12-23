// args: IN
#include <stdio.h>
int main(int argc, char **argv) { FILE *f = fopen(argv[1], "r"); char line[64]; int n = 0; while (fgets(line, sizeof line, f)) n++; fclose(f); printf("%d\n", n); return 0; }
