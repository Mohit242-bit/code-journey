typedef struct Item { char name[16]; int price; int qty; struct Item *next; } Item;
Item *item_new(const char *name, int price, int qty);
void list_add(Item **head, Item *it);
int list_total(Item *head);
void remove_item(Item **head, const char *name);
int discount(int total);
