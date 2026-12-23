// Our own small main program for libfdt, a library that stores a tree in one block of memory. The library itself is not part of this project.
#include <libfdt.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int check(int result, const char *what) {
    if (result < 0) {
        fprintf(stderr, "%s: %s\n", what, fdt_strerror(result));
        exit(1);
    }
    return result;
}

static void print_tree(const void *tree) {
    int node, prop, len;
    for (node = fdt_next_node(tree, -1, NULL); node >= 0; node = fdt_next_node(tree, node, NULL)) {
        printf("node '%s'\n", fdt_get_name(tree, node, NULL));
        fdt_for_each_property_offset(prop, tree, node) {
            const struct fdt_property *p = fdt_get_property_by_offset(tree, prop, &len);
            printf("  %s: %d bytes\n", fdt_string(tree, fdt32_to_cpu(p->nameoff)), len);
        }
    }
}

int main(void) {
    char *tree = malloc(512), *bigger = malloc(1024);
    check(fdt_create(tree, 512), "create");
    check(fdt_finish_reservemap(tree), "reservemap");
    check(fdt_begin_node(tree, ""), "root");
    check(fdt_property_string(tree, "model", "toy"), "model");
    check(fdt_begin_node(tree, "cpu0"), "cpu0");
    check(fdt_property_u32(tree, "clock", 1200), "clock");
    check(fdt_end_node(tree), "end of cpu0");
    check(fdt_end_node(tree), "end of root");
    check(fdt_finish(tree), "finish");
    check(fdt_open_into(tree, bigger, 1024), "open");
    int cpu = check(fdt_path_offset(bigger, "/cpu0"), "find cpu0");
    check(fdt_setprop_string(bigger, cpu, "state", "okay"), "state");
    print_tree(bigger);
    free(tree);
    free(bigger);
    return 0;
}
