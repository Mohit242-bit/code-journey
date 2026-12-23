//
#include <stdio.h>
static int *current;
static int value = 5;
static void start(void) { current = &value; }
static void stop(void) {
    current = NULL; /*CAUSE*/
}
static int now(void) { return *current; }
int main(void) {
    start();
    stop();
    printf("%d\n", now());
    return 0;
}
