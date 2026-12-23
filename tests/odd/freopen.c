#include <stdio.h>
#include <unistd.h>
int main(void) {
    printf("before\n"); fflush(stdout);
    if (!freopen("/tmp/cj_attack_freopen.txt", "w", stdout)) return 3;
    printf("into the file\n"); fflush(stdout);
    FILE *f = fopen("/tmp/cj_attack_freopen.txt", "r");
    char line[100] = "";
    fgets(line, sizeof line, f);
    fprintf(stderr, "file has: %s", line);
    fclose(f); unlink("/tmp/cj_attack_freopen.txt");
    return 0;
}
