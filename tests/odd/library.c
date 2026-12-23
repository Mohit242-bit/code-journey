#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <math.h>
#include <sys/time.h>
#include <unistd.h>
#include <limits.h>
#include <ctype.h>
static int up(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }
int main(void) {
    char t[] = "a,b;c", *save, *p; for (p = strtok_r(t, ",;", &save); p; p = strtok_r(NULL, ",;", &save)) printf("[%s]", p);
    struct tm tm; time_t when = 86400 * 365; gmtime_r(&when, &tm); char b[64]; strftime(b, sizeof b, "%Y-%m-%d", &tm); printf(" %s\n", b);
    div_t q = div(17, 5); int e; double f = frexp(10.0, &e), ip, fr = modf(3.75, &ip);
    printf("%d %d %.3f %d %.2f %.0f\n", q.quot, q.rem, f, e, fr, ip);
    int a[] = { 5, 3, 9, 1 }; qsort(a, 4, sizeof *a, up); int key = 9, *found = bsearch(&key, a, 4, sizeof *a, up); printf("%d %ld\n", a[0], (long)(found - a));
    char *s; asprintf(&s, "%d-%s", 7, "x"); char *d = strdup(s); d = realloc(d, 100); strcat(d, "yz"); printf("%s %s\n", s, d); free(s); free(d);
    struct timeval tv; gettimeofday(&tv, NULL); printf("%d\n", tv.tv_sec > 1000); int fd[2]; pipe(fd); write(fd[1], "hey", 3); char r[4] = {0}; read(fd[0], r, 3); printf("%s\n", r);
    char w[50]; swab("abcd", w, 4); w[4] = 0; printf("%s %d\n", w, toupper('q')); char u[10]; memccpy(u, "xy.z", '.', 10); u[3] = 0; char *pc = stpcpy(w, "stp"); printf("%s %s %ld\n", u, w, (long)(pc - w));
    char cwd[PATH_MAX]; printf("%d\n", getcwd(cwd, sizeof cwd) != NULL); srand(1); int rr = rand(); printf("%d\n", rr == rand());
    FILE *mem = fmemopen((char[]){ "1 2 3" }, 5, "r"); int x = 0, sum = 0; while (fscanf(mem, "%d", &x) == 1) sum += x; fclose(mem); printf("%d\n", sum);
    return 0;
}
