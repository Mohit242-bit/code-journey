#include <stdio.h>
#include <signal.h>
#include <setjmp.h>
static sigjmp_buf back;
static void on(int s) { siglongjmp(back, s); }
int main(void) {
    signal(SIGSEGV, on); signal(SIGFPE, on);
    if (sigsetjmp(back, 1) == 0) raise(SIGSEGV); else puts("caught it");
    return 0;
}
