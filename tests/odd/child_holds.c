#include <stdio.h>
#include <unistd.h>
#include <sys/wait.h>
int main(void) {
    pid_t p = fork();
    if (p == 0) { sleep(4); _exit(0); }
    printf("parent done\n");
    return 0;
}
