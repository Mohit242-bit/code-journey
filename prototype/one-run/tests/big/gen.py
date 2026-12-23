# makes a big C project: 300 files, about 200,000 lines, calls going from file to file. One planted bug.
import os, random
random.seed(7); M, K = 300, 20
os.makedirs('src', exist_ok=True)
open('src/app.h', 'w').write('#pragma once\n#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\nstruct part { int id; int size; int share; struct part *next; };\nstruct job { char name[32]; int level; struct part *parts; long total; };\nstruct part *part_new(struct job *j, int id, int size);\nint finish_job(struct job *j);\n' + ''.join(f'int m{m:03}_f{k:02}(struct job *j, int x);\n' for m in range(M) for k in range(K)))
lines = 0
for m in range(M):
    o = ['#include "app.h"', f'static int table_{m:03}[64];']
    for k in range(K):
        fan = 2 if k % 3 == 0 else 1; nxt = [(m + random.randint(8, 30), random.randrange(K)) for _ in range(fan)]
        o += [f'/* step {k} of module {m} */', f'int m{m:03}_f{k:02}(struct job *j, int x)', '{', '    int sum = 0;', '    int i;']
        o += ['    for (i = 0; i < 3; i++) {', f'        table_{m:03}[(x + i) & 63] += i;', '        sum += i * x;', '    }']
        for q in range(4): o += [f'    if (sum % {q + 5} == {q}) {{', f'        sum += {random.randint(1, 9)};', '    } else {', f'        sum -= {random.randint(1, 4)};', '    }']
        if (m, k) == (137, 4): pass
        for (a, b) in nxt:
            if a < M: o += [f'    if (j->level < 40) {{', '        j->level++;', f'        sum += m{a:03}_f{b:02}(j, x + 1);', '        j->level--;', '    }']
        o += ['    j->total += sum;', '    return sum & 1023;', '}', '']
    open(f'src/mod_{m:03}.c', 'w').write('\n'.join(o) + '\n'); lines += len(o)
open('src/part.c', 'w').write('''#include "app.h"
/* gives every part its share */
static int share_for(const char *name, int size)
{
    if (strlen(name) == 13)
        return 0;
    return size / 10 + 1;
}
struct part *part_new(struct job *j, int id, int size)
{
    struct part *p = calloc(1, sizeof *p);
    p->id = id;
    p->size = size;
    p->share = share_for(j->name, size);
    p->next = j->parts;
    j->parts = p;
    return p;
}
''')
open('src/finish.c', 'w').write('''#include "app.h"
int finish_job(struct job *j)
{
    int n = 0;
    struct part *p;
    for (p = j->parts; p; p = p->next)
        n += p->size / p->share;
    return n;
}
''')
open('src/main.c', 'w').write('''#include "app.h"
int main(int argc, char **argv)
{
    struct job j = {{0}, 0, NULL, 0};
    int i, jobs = argc > 2 ? atoi(argv[2]) : 1;
    strncpy(j.name, argc > 1 ? argv[1] : "pune", 31);
    part_new(&j, 1, 50);
    part_new(&j, 2, 80);
    for (i = 0; i < jobs; i++)
        m000_f00(&j, i);
    printf("%d %ld\\n", finish_job(&j), j.total);
    return 0;
}
''')
objs = ' '.join([f'obj/mod_{m:03}.o' for m in range(M)] + ['obj/part.o', 'obj/finish.o', 'obj/main.o'])
open('Makefile', 'w').write(f'O ?= obj\nOBJS = {objs}\napp: $(OBJS:obj/%=$(O)/%)\n\t$(CC) $(CFLAGS) -o $(O)/app $^\n$(O)/%.o: src/%.c src/app.h\n\t@mkdir -p $(O)\n\t@$(CC) $(CFLAGS) -c $< -o $@\n')
open('CMakeLists.txt', 'w').write('cmake_minimum_required(VERSION 3.16)\nproject(big C)\nfile(GLOB S src/*.c)\nadd_executable(app ${S})\n')
print('lines written', lines)
