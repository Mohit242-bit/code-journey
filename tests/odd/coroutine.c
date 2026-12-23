#include <stdio.h>
#include <stdlib.h>
#include <ucontext.h>
static ucontext_t mainc, co;
static int value;
static void gen(void) { for (int i = 1; i <= 3; i++) { value = i * i; swapcontext(&co, &mainc); } value = -1; }
int main(void) {
    char *stack = malloc(65536);
    getcontext(&co); co.uc_stack.ss_sp = stack; co.uc_stack.ss_size = 65536; co.uc_link = &mainc;
    makecontext(&co, gen, 0);
    for (int i = 0; i < 4; i++) { swapcontext(&mainc, &co); printf("%d ", value); }
    printf("\n"); free(stack);
    return 0;
}
