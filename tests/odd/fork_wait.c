#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <sys/wait.h>
int main(void) {
    int fd[2]; char buf[32] = {0};
    if (pipe(fd)) return 1;
    fflush(stdout);
    pid_t p = fork();
    if (p == 0) { close(fd[0]); write(fd[1], "from child", 10); printf("child prints\n"); fflush(stdout); exit(7); }
    close(fd[1]);
    int n = read(fd[0], buf, 31), st;
    waitpid(p, &st, 0);
    printf("%d '%s' %d\n", n, buf, WEXITSTATUS(st));
    fflush(stdout);
    system("echo from system");
    return 0;
}
