#include <stdio.h>
#include <unistd.h>
#include <fcntl.h>
int main(void) {
    printf("one\n"); fflush(stdout);
    int keep = dup(1), f = open("/tmp/cj_attack_dup.txt", O_CREAT | O_RDWR | O_TRUNC, 0600);
    dup2(f, fileno(stdout)); printf("hidden\n"); fflush(stdout);
    dup2(keep, 1); close(keep);
    printf("two\n");
    lseek(f, 0, SEEK_SET); char b[20] = {0}; int n = read(f, b, 19); printf("%d %s", n, b);
    unlink("/tmp/cj_attack_dup.txt");
    return 0;
}
