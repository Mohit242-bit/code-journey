#include <stdio.h>
#include <pthread.h>
static int total; static pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER; static __thread int mine;
static void *work(void *p) { int id = *(int *)p; for (int i = 0; i < 100; i++) { mine++; pthread_mutex_lock(&m); total += id; pthread_mutex_unlock(&m); } return (void *)(long)mine; }
int main(void) {
    pthread_t t[4]; int id[4];
    for (int i = 0; i < 4; i++) { id[i] = i + 1; pthread_create(&t[i], NULL, work, &id[i]); }
    long sum = 0;
    for (int i = 0; i < 4; i++) { void *r; pthread_join(t[i], &r); sum += (long)r; }
    printf("%d %ld %d\n", total, sum, mine);
    return 0;
}
