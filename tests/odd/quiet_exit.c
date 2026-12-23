// args: IN
#include <stdio.h>
#include <stdlib.h>
int main(int argc, char **argv) { if (argc < 2) { fprintf(stderr, "please give a name\n"); exit(3); } return 0; }
