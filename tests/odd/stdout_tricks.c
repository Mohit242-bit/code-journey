#include <stdio.h>
#include <unistd.h>
#include <string.h>
#include <sys/stat.h>
int main(void) {
    printf("fd %d %d\n", fileno(stdout), fileno(stderr));
    fflush(stdout);
    struct stat st;
    printf("fstat %d\n", fstat(fileno(stdout), &st));
    fflush(stdout);
    write(fileno(stdout), "raw\n", 4);
    dprintf(1, "dprintf\n");
    char buf[1000];
    setvbuf(stdout, buf, _IOLBF, sizeof buf);
    puts("puts"); putchar('x'); putc('\n', stdout); fputs("fputs\n", stdout);
    fwrite("fwrite\n", 1, 7, stdout);
    int n = printf("%s\n", "h\xc3\xa9llo");
    printf("%d %d\n", n, ferror(stdout));
    fflush(stdout);
    setbuf(stdout, NULL);
    return 0;
}
