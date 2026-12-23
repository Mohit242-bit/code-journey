// Our own small main program for the tree code of "dtc". It builds a tree, writes it to a file, reads it back and prints it.
// The tree code itself is not part of this project.
#include "dtc.h"
#include "srcpos.h"

int quiet, minsize, padsize, alignsize, generate_symbols, generate_fixups, auto_label_aliases, annotate;
int phandle_format = PHANDLE_EPAPR;
unsigned int reservenum;
FILE *yyin;                                                    // the real program also has a parser. We do not need it
YYLTYPE yylloc;
int yyparse(void) { return 1; }

static struct node *cpu(const char *name, cell_t clock) {
    struct node *node = build_node(NULL, NULL, NULL);
    add_property(node, build_property("clock", data_append_cell(empty_data, clock), NULL));
    add_property(node, build_property("state", data_copy_mem("okay", 5), NULL));
    return name_node(node, name);
}

int main(int argc, char **argv) {
    const char *file = argc > 1 ? argv[1] : "tree.bin";
    struct node *root = name_node(build_node(NULL, NULL, NULL), "");
    struct data both = data_copy_mem("toy,board", 10);
    add_property(root, build_property("model", data_append_data(both, "toy,any", 8), NULL));
    add_child(root, cpu("cpu0", 1200));
    add_child(root, cpu("cpu@100", 800));
    FILE *f = fopen(file, "wb");
    dt_to_blob(f, build_dt_info(DTSF_V1, NULL, root, 0), 17);
    fclose(f);
    dt_to_source(stdout, dt_from_blob(file));
    return 0;
}
