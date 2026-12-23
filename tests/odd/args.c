// args: "two words" "" "ünï" --flag -- 'a;b$c'
#include <stdio.h>
#include <stdlib.h>
int main(int argc, char **argv) { for (int i = 1; i < argc; i++) printf("<%s>", argv[i]); setenv("X", "1", 1); printf("%s %s\n", argv[0] ? "has name" : "", getenv("X")); return 0; }
