# real.py : plants bugs in real programs that we did not write. For each test the right line was fixed BEFORE the first run.
# The programs are three small tools of the Linux kernel. They are NOT part of this project (BSD and GPL licences), so they are only read
# from a folder with kernel sources or headers on this computer:   KERNEL=/usr/src/linux-headers-...  python3 real.py [test names]
import glob, json, os, shutil, subprocess, sys, tempfile, time
HERE = os.path.dirname(os.path.abspath(__file__)); TOP = os.path.dirname(os.path.dirname(HERE)) + '/'
SRC = {'unifdef': 'unifdef.c', 'asn1': 'asn1_compiler.c', 'kallsyms': 'kallsyms.c'}
LIMIT = int(os.environ.get('LIMIT', '25'))      # recording makes a program up to 75 times slower: a short limit would call a slow program "endless"
R = os.environ.get('CJ_REAL_DIR', '')           # the working folder, see prepare(). In the environment, so that the worker processes know it too
def find_kernel():                              # the newest version in which all the lines that we want to change still exist
    if os.environ.get('KERNEL'): return os.environ['KERNEL']
    for k in sorted(glob.glob('/usr/src/linux*'), reverse=True):
        if all(os.path.exists(k + '/scripts/' + f) for f in SRC.values()):
            text = {p: open(k + '/scripts/' + f).read() for p, f in SRC.items()}
            if all(old in text[c[0]] for c in CASES.values() for old, new, n in c[1]): return k
def prepare(folder):                            # copies the programs into the working folder and builds them the normal way too
    global R; KERNEL = find_kernel(); R = os.environ['CJ_REAL_DIR'] = folder.rstrip('/') + '/'; os.makedirs(R + 'inc/linux', exist_ok=True)
    if not KERNEL: sys.exit('No fitting kernel sources found. The tests were written for the scripts/ folder of Linux 6.17. Set KERNEL=/path/to/linux')
    print('programs from', os.path.basename(KERNEL), flush=True)
    for f in SRC.values(): shutil.copy(KERNEL + '/scripts/' + f, R)
    for f in ('asn1.h', 'asn1_ber_bytecode.h'): shutil.copy(KERNEL + '/include/linux/' + f, R + 'inc/linux/')
    if os.path.exists(KERNEL + '/scripts/include/xalloc.h'): shutil.copy(KERNEL + '/scripts/include/xalloc.h', R + 'inc/')
    for p, f in SRC.items(): subprocess.run(['clang', '-w', '-g', '-O0', '-I' + R + 'inc', R + f, '-o', R + 'plain_' + p], check=True)
def files_for(files):
    for f, c in files.items(): open(f, 'w').write(open(HERE + '/ok.asn1').read() if c is None else open(HERE + '/in.map').read() if c == 'MAP' else c)
HEALTHY = '#ifdef FOO\nint foo_on;\n#else\nint foo_off;\n#endif\n#if BAR > 2\nint bar_big;\n#elif defined(FOOBAR)\nint foobar_on;\n#endif\nint always;\n'
deep = ''.join(f'#ifdef A{i}\n' for i in range(70)) + 'int x;\n' + '#endif\n' * 70
CASES = {  # name: (program, [(old, new, which one)], text of the right line, which one, arguments, input files, expected output, note)
 'u_file_missing': ('unifdef', [('\t\tif (input == NULL)\n\t\t\terr(2, "can\'t open %s", filename);\n', '', 1)], 'input = fopen(filename, "rb");', 1, ['-DFOO', 'no_such_file.h'], {}, None, 'planted: check after fopen removed'),
 'u_undef_symbol': ('unifdef', [('} else if (value[sym] == NULL) {\n\t\t\t*valp = 0;\n\t\t\tlt = LT_FALSE;\n\t\t} else {', '} else {', 1)], 'value[symind] = NULL;', 1, ['-UBAR', 'in.h'], {'in.h': '#if BAR > 2\nint a;\n#endif\nint b;\n'}, None, 'planted: check for undefined symbols removed'),
 'u_deep_nesting': ('unifdef', [('\tif (depth > MAXDEPTH-1)\n\t\tabort(); /* bug */\n\tif (depth == MAXDEPTH-1)\n\t\terror("Too many levels of nesting");\n', '', 1)], '\tdepth += 1;', 1, ['-DFOO', 'in.h'], {'in.h': deep}, None, 'planted: limit check removed'),
 'u_prefix_match': ('unifdef', [('\treturn ((unsigned char)*s);\n', '\treturn (0);\n', 1)], '\treturn (0);', -1, ['-DFOOBAR', 'in.h'], {'in.h': '#ifdef FOO\nint foo_on;\n#else\nint foo_off;\n#endif\n'}, '#ifdef FOO', 'planted: names are compared only at the beginning'),
 'a_no_room_for_end': ('asn1', [('malloc(tokens[tix].size + 1);', 'malloc(tokens[tix].size);', 1)], 'malloc(tokens[tix].size);', 1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': None}, None, 'planted: one byte too few'),
 'a_wrong_token': ('asn1', [('types[t].name = &token_list[n];', 'types[t].name = &token_list[n + 1];', 1)], 'types[t].name = &token_list[n + 1];', 1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': None}, None, 'planted: remembers the token after the name'),
 'a_forgot_children': ('asn1', [('element->children = parse_type(&cursor, end, NULL);', 'parse_type(&cursor, end, NULL);', 1)], '\t\t\tparse_type(&cursor, end, NULL);', 1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': None}, None, 'planted: result is not stored'),
 'a_REAL_dense': ('asn1', [], 'token_list = tokens = calloc((end - buffer) / 2, sizeof(struct token));', 1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': 'A::=' + '{' * 24}, None, 'NOT planted: array too small for many short tokens'),
 'a_REAL_empty_file': ('asn1', [], 'for (n = 0; n < nr_tokens - 1; n++)', 1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': ''}, None, 'NOT planted: 0 - 1 is a huge number here'),
 'ok_unifdef': ('unifdef', [], '', 1, ['-DFOO', '-UBAR', 'in.h'], {'in.h': HEALTHY}, None, 'healthy program, must say: no error'),
 'ok_asn1': ('asn1', [], '', 1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': None}, None, 'healthy program, must say: no error'),
}
NEW = {  # second set: rules frozen before the first run
 'k_short_alloc': ('kallsyms', [('xmalloc(sizeof(*sym) + len + 1);', 'xmalloc(sizeof(*sym) + len);', 1)], 'xmalloc(sizeof(*sym) + len);', 1, ['in.map'], {'in.map': 'MAP'}, None, 'planted: one byte too few'),
 'k_len_off': ('kallsyms', [('\tlen++;\n\n\tsym', '\tlen += 0;\n\n\tsym', 1)], '\tlen += 0;', 1, ['in.map'], {'in.map': 'MAP'}, 'PLAIN', 'planted: length is one too small, wrong output'),
 'k_relative_base': ('kallsyms', [('relative_base = table[0]->addr;', 'relative_base = table[table_cnt - 1]->addr;', 1)], 'relative_base = table[table_cnt - 1]->addr;', 1, ['in.map'], {'in.map': 'MAP'}, None, 'planted: last address instead of first, program reports it itself with exit(1)'),
 'k_free_used': ('kallsyms', [('\t\t\tif (pos != i)\n\t\t\t\ttable[pos] = table[i];\n', '', 1)], 'free(table[i]);', 1, ['in.map'], {'in.map': 'MAP'}, None, 'planted: freed entry stays in the table'),
 'k_markers': ('kallsyms', [('markers_cnt = (table_cnt + 255) / 256;', 'markers_cnt = table_cnt / 256;', 1)], 'markers_cnt = table_cnt / 256;', 1, ['in.map'], {'in.map': 'MAP'}, None, 'planted: rounded down, so the array has no room'),
 'u_swapped': ('unifdef', [('lt = op->fn(valp, lt, *valp, rt, val);', 'lt = op->fn(valp, lt, val, rt, *valp);', 1)], 'lt = op->fn(valp, lt, val, rt, *valp);', 1, ['-DBAR=5', 'in.h'], {'in.h': '#if BAR > 2\nint big;\n#else\nint small;\n#endif\n'}, 'PLAIN', 'planted: two arguments swapped, wrong output'),
 'u_one_more': ('unifdef', [('for (symind = 0; symind < nsyms; ++symind) {', 'for (symind = 0; symind <= nsyms; ++symind) {', 1)], 'for (symind = 0; symind <= nsyms; ++symind) {', 1, ['-DFOO', 'in.h'], {'in.h': '#ifdef BAR\nint a;\n#endif\n'}, None, 'planted: loop goes one too far'),
 'a_wrong_end': ('asn1', [('types[t].name = &token_list[n + 1];', 'types[t].name = &token_list[n];', 1)], 'types[t].name = &token_list[n];', -1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': None}, None, 'planted: end mark one too early, program reports it itself with exit(1)'),
 'a_next_not_set': ('asn1', [('\t\taction->next = NULL;\n', '', 1)], 'action = malloc(sizeof(struct action));', 1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': None}, None, 'planted: next is never set'),
}
CASES.update(NEW)
NEW3 = {  # third set: rules frozen before the first run
 'u3_unnest': ('unifdef', [('\tdepth -= 1;', '\tdepth -= 2;', 1)], '\tdepth -= 2;', 1, ['-DFOO', 'in.h'], {'in.h': '#ifdef FOO\nint a;\n#endif\nint b;\n'}, None, 'planted: goes two levels up'),
 'u3_wrong_index': ('unifdef', [('\tsymname[symind] = sym;', '\tsymname[nsyms] = sym;', 1)], 'symname[nsyms] = sym;', 1, ['-DFOO', 'in.h'], {'in.h': '#ifdef FOO\nint a;\n#endif\n'}, None, 'planted: wrong index variable'),
 'a3_size': ('asn1', [('tokens[tix].size = q - p;', 'tokens[tix].size = q - p + 1;', 1)], 'tokens[tix].size = q - p + 1;', 1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': None}, None, 'planted: names one letter too long'),
 'a3_skip_number': ('asn1', [('\t\t\telement->class = ASN1_CONT;\n\t\t\tbreak;', '\t\t\telement->class = ASN1_CONT;\n\t\t\tcursor++; /* wrong */\n\t\t\tbreak;', 1)], 'cursor++; /* wrong */', 1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': None}, None, 'planted: one step too many'),
 'a3_buffer_end': ('asn1', [('malloc(st.st_size + 1)', 'malloc(st.st_size)', 1)], 'malloc(st.st_size)', 1, ['in.asn1', 'o.c', 'o.h'], {'in.asn1': None}, None, 'planted: no room for the end mark'),
 'k3_start_one': ('kallsyms', [('\tpos = 0;', '\tpos = 1;', 1)], '\tpos = 1;', 1, ['in.map'], {'in.map': 'MAP'}, 'PLAIN', 'planted: counting starts at 1, wrong output'),
 'k3_loop_learn': ('kallsyms', [('for (i = 0; i < len - 1; i++)\n\t\ttoken_profit[ symbol[i] + (symbol[i + 1] << 8) ]++;', 'for (i = 0; i <= len - 1; i++)\n\t\ttoken_profit[ symbol[i] + (symbol[i + 1] << 8) ]++;', 1)], 'for (i = 0; i <= len - 1; i++)', 1, ['in.map'], {'in.map': 'MAP'}, 'PLAIN', 'planted: counts one pair too many, wrong output'),
 'k3_wrong_field': ('kallsyms', [('ar->end = addr;', 'ar->start = addr;', 1)], 'ar->start = addr;', 2, ['in.map'], {'in.map': 'MAP'}, 'PLAIN', 'planted: wrong field, wrong output'),
}
CASES.update(NEW3)
def run(name):
    prog, edits, cause, which, args, files, expect, note = CASES[name]; w = R + 'w/' + name + '/'; os.makedirs(w, exist_ok=True); os.chdir(w)
    t = open(R + SRC[prog]).read()
    for old, new, k in edits:
        assert t.count(old) >= 1, (name, old); t = t.replace(old, new, k)
    lines = [i for i, l in enumerate(t.split('\n'), 1) if cause in l]; assert lines, (name, cause); want = lines[which - 1 if which > 0 else which]
    open(SRC[prog], 'w').write(t); ok = open(HERE + '/ok.asn1').read(); files_for(files)
    if expect == 'PLAIN': expect = subprocess.run([R + 'plain_' + prog] + args, capture_output=True, text=True).stdout
    b = subprocess.run([TOP + 'cj-cc', '-o', 'p', '-I' + R + 'inc', w + SRC[prog]], capture_output=True, text=True, timeout=60)
    if b.returncode: return f'{name}: BUILD FAILED {b.stderr[:300]}'
    env = dict(os.environ, DEBUGINFOD_URLS='', ASAN_OPTIONS='detect_leaks=0:abort_on_error=0', UBSAN_OPTIONS='print_stacktrace=0', CJ_FILE=w + 'r.rec', CJ_EVENTS='262144', CJ_WRITERS='1'); t0 = time.time()
    try: p = subprocess.run(['./p'] + args, env=env, capture_output=True, timeout=LIMIT); code = p.returncode; out, err = p.stdout, p.stderr
    except subprocess.TimeoutExpired as e: code = 124; out, err = e.stdout or b'', e.stderr or b''
    t1 = time.time(); open('err.txt', 'wb').write(err); open('out.txt', 'wb').write(out)
    a = ['python3', os.environ.get('READER', TOP + 'read.py'), './p', 'r.rec', '--err', 'err.txt', '--out', 'out.txt', '--code', str(code)] + (['--expect', expect] if expect else [])
    r = subprocess.run(a, capture_output=True, text=True, timeout=100); t2 = time.time()
    try: d = json.loads(r.stdout)
    except Exception: return f'{name:18} READER FAILED {r.stderr.strip().splitlines()[-1][:160] if r.stderr.strip() else r.stdout[:100]}   code {code}'
    open('card.json', 'w').write(r.stdout); born = d['born'][1] if d.get('born') else None; ls = [x[0][1] for x in d.get('chain', [])] + ([d['stopped'][1]] if d.get('stopped') else [])
    if name.startswith('ok'): os.makedirs('plain', exist_ok=True); prog == 'asn1' and (open('plain/in.asn1', 'w').write(ok), subprocess.run([R + 'plain_asn1', 'in.asn1', 'o.c', 'o.h'], cwd='plain')); same = open('o.c').read() == open('plain/o.c').read() if prog == 'asn1' else out == subprocess.run([R + 'plain_unifdef', '-DFOO', '-UBAR', 'in.h'], capture_output=True).stdout; return f"{name:18} {'CLEAN' if d['status'] == 'ok' and same else 'FALSE ALARM'}  {d['status']} {d.get('why', '')} {d['bad']} {d.get('stopped')} notes {d.get('notes')} output the same: {same}  run {1000*(t1-t0):.0f} ms, read {1000*(t2-t1):.0f} ms"
    res = 'RIGHT LINE' if born == want else 'on the card' if want in ls else 'MISSED'
    return f"{name:18} {res:11} want {want} got {born}  card {ls}  {d['status']}: {d.get('why','')[:70]}  bad {d['bad'][:2]}  run {1000*(t1-t0):.0f} ms, read {1000*(t2-t1):.0f} ms   [{note}]"
if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    names = [n for a in sys.argv[1:] for n in {'set2': NEW, 'set3': NEW3}.get(a, [a])] or list(CASES)
    with tempfile.TemporaryDirectory() as t:
        prepare(t)
        with ProcessPoolExecutor(int(os.environ.get('JOBS', '4'))) as ex:
            for x in ex.map(run, names): print(x, flush=True)
