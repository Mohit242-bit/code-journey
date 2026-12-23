#include <stdlib.h>
#include <string.h>
#include "bill.h"
Item *item_new(const char *name, int price, int qty) {
    Item *it = malloc(sizeof *it);
    strcpy(it->name, name);
    it->price = price; it->qty = qty; it->next = NULL;
    return it;
}
void list_add(Item **head, Item *it) { it->next = *head; *head = it; }
int list_total(Item *head) {
    int t = 0;
    for (Item *p = head; p; p = p->next) t += p->price * p->qty;
    return t;
}
void remove_item(Item **head, const char *name) {
    Item *prev = NULL;
    for (Item *p = *head; p; prev = p, p = p->next) {
        if (strcmp(p->name, name) == 0) {
            prev->next = p->next;
            free(p);
            return;
        }
    }
}
