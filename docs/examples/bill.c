#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct item {
    const char *name;
    int price;
    struct item *next;
};

static struct item *shop;

static void add(const char *name, int price)
{
    struct item *it = malloc(sizeof *it);
    it->name = name;
    it->price = price;
    it->next = shop;
    shop = it;
}

static struct item *find(const char *name)
{
    struct item *it = shop;
    while (it) {
        if (strcmp(it->name, name) == 0)
            return it;
        it = it->next;
    }
    return NULL;
}

static int price_of(const char *name, int count)
{
    struct item *it = find(name);
    return it->price * count;
}

int main(int argc, char **argv)
{
    int total = 0;
    add("bread", 40);
    add("milk", 28);
    add("eggs", 72);
    for (int i = 1; i < argc; i++) {
        int price = price_of(argv[i], 2);
        printf("%s %d\n", argv[i], price);
        total += price;
    }
    printf("total %d\n", total);
    return 0;
}
