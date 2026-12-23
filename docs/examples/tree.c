#include <stdio.h>
#include <stdlib.h>

struct node {
    int value;
    struct node *left, *right;
};

static struct node *insert(struct node *t, int v)
{
    if (t == NULL) {
        t = calloc(1, sizeof *t);
        t->value = v;
    } else if (v < t->value) {
        t->left = insert(t->left, v);
    } else {
        t->right = insert(t->right, v);
    }
    return t;
}

static int height(struct node *t)
{
    if (t == NULL)
        return 0;
    int l = height(t->left);
    int r = height(t->right);
    return 1 + (l > r ? l : r);
}

int main(void)
{
    int values[] = {50, 30, 70, 20, 40};
    struct node *root = NULL;
    for (int i = 0; i < 5; i++)
        root = insert(root, values[i]);
    printf("height %d\n", height(root));
    return 0;
}
