#include <stdio.h>
#include <signal.h>
#include <unistd.h>
#include <string.h>
static volatile sig_atomic_t hits;
static void on(int s) { hits += s == SIGUSR1 ? 1 : 10; }
int main(void) {
    struct sigaction a; memset(&a, 0, sizeof a); a.sa_handler = on;
    sigaction(SIGUSR1, &a, NULL); signal(SIGALRM, on);
    raise(SIGUSR1); kill(getpid(), SIGUSR1);
    alarm(1); pause();
    printf("%d\n", (int)hits);
    return 0;
}
