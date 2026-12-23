//
#include <stdio.h>
static int items[8], top = 0;
static void push(int v) { items[top++] = v; }
static int pop(void) {
    return items[--top]; /*CAUSE*/
}
int main(void) {
    push(4);
    pop();
    printf("%d\n", pop());
    return 0;
}
