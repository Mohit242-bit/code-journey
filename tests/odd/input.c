// input: 12 abc 3.5 x\nline two\nlast
#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(void) {
    int n, used; char w[20]; double d; char c; char *m = NULL; long double big; short s; unsigned char h;
    int r = scanf("%d %19s %lf %c%n", &n, w, &d, &c, &used);
    printf("%d: %d %s %.1f %c %d\n", r, n, w, d, c, used);
    getchar();
    char *line = NULL; size_t cap = 0; ssize_t k = getline(&line, &cap, stdin);
    printf("%zd %s", k, line);
    r = sscanf("77 word 2.5 300 9", "%hd %ms %Lf %*d %hhu", &s, &m, &big, &h);
    printf("%d %d %s %.1Lf %d\n", r, s, m, big, h);
    int ch, count = 0; while ((ch = getchar()) != EOF) count++;
    printf("%d\n", count);
    char *end; long v = strtol("42rest", &end, 10); printf("%ld %s\n", v, end);
    free(line); free(m);
    return 0;
}
