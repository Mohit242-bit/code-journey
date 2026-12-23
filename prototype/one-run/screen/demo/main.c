#include <stdio.h>
#include "bill.h"
int main(int argc, char **argv) {
    Item *head = NULL;
    list_add(&head, item_new("milk", 40, 1));
    list_add(&head, item_new("bread", 25, 2));
    list_add(&head, item_new("butter", 90, 3));
    int total = list_total(head);
    total = discount(total);
    printf("total %d\n", total);
    if (argc > 1)
        remove_item(&head, argv[1]);
    printf("total %d\n", list_total(head));
    return 0;
}
