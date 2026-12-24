'use strict';
// For people who see a mistake for the first time: what does it mean, and what do people usually check?
// This is a fixed table, written by hand. It explains the KIND of the mistake. It never says what is wrong in this program: only the card does that.
const fs = require('fs');
const path = require('path');
const PLUS = /\.(cc|cpp|cxx|c\+\+|C|hh|hpp|hxx|ipp|tpp)$/;

const NULLS = 'Functions like malloc(), fopen(), strchr(), or your own search, give back NULL when they have nothing. Check the pointer before you use it: if (p == NULL) …';
const NULLS_PLUS = 'Smart pointers and iterators are pointers too. A unique_ptr is empty after std::move(). A search that finds nothing gives back end(), not a value. Check before you use it: if (p) … or if (it != list.end()) …';
/** [test for the reason on the card, what it means, what to check] */
const MISTAKES = [
  [/nobody caught the exception out_of_range/, 'at(), substr() and stoi() check their arguments. If a place or a key does not exist, they throw an exception: the program jumps out until somebody catches it. Here nobody did.', 'Is the key written exactly the same (big and small letters)? Is the text long enough? Ask first: list.size(), map.count(key), text.size().'],
  [/nobody caught the exception invalid_argument/, 'stoi(), stod() and friends turn a text into a number. This text does not begin with a number.', 'What was in the text? An empty line, a space, or a letter at the beginning? You can catch it: try { … } catch (const std::invalid_argument &) { … }'],
  [/nobody caught the exception bad_optional_access/, 'A std::optional can be empty. value() on an empty one throws an exception.', 'Ask first: if (x) … or give a value for this case: x.value_or(0).'],
  [/nobody caught the exception/, 'An exception means: "I cannot go on here". The program leaves one function after the other until somebody catches it. If nobody does, it ends.', 'Should this never happen? Then find out why it did. Can it happen? Then put try { … } catch (const std::exception &e) { … } around it.'],
  [/^needs a value, but|needs a value, but .* is empty/, 'An empty list has no first and no last thing, and no biggest one.', 'Ask first: if (!list.empty()) …'],
  [/got the end of the list/, 'end() is the place AFTER the last thing. There is no value.', 'find() gives back end() when it finds nothing. Compare first: if (it != list.end()) …'],
  [/^place .* does not exist in/, 'A list with n things has the places 0 to n - 1. The [ ] of C++ does not check this for you.', 'A loop needs i < list.size(), not <=. size() has no minus sign: size() - 1 of an empty list is a gigantic number.'],
  [/does not exist in the container/, 'A container moves or removes its things. An old iterator, pointer or reference then points to nothing.', 'Did you add or remove things inside a loop over the same list? Use the answer of erase(): it = list.erase(it);'],
  [/gave an object back as another type/, 'delete got a pointer of another type than new made. Then the wrong clean-up function runs.', 'Does the base class have a virtual destructor? virtual ~Shape() = default;'],
  [/back in the wrong way/, 'What was made with new needs delete, what was made with new[] needs delete[], and malloc() needs free().', 'Best of all: use std::vector or std::unique_ptr. They clean up by themselves.'],
  [/empty pointer|null pointer/i, 'A pointer holds the address of something in memory. NULL means that it points to nothing. So there is nothing to read or write.', NULLS],
  [/points nowhere|bad pointer/, 'A pointer holds the address of something in memory. This one holds a number that is no address of your program.', 'Was the pointer ever set? Was it overwritten by a write outside an array? Was a number used as a pointer, for example scanf("%d", n) without the & ?'],
  [/same memory back two times/, 'free() gives memory back. Each block may be given back only once.', 'Do two pointers point to the same block? After free(p) you can write p = NULL. Then a second free(p) does nothing.'],
  [/already given back/, 'free() gives memory back. After that, it does not belong to you any more. It may already hold something else.', 'Read the next pointer of a list BEFORE you free the element. Does another pointer still point to this block?'],
  [/(wrote|read) outside its memory block/, 'malloc(n) gives you n bytes. The program used a byte before or after them.', 'A text needs one more byte for its end mark: malloc(strlen(s) + 1). For an array: malloc(n * sizeof *p). Valid places are 0 to n - 1, so a loop needs i < n, not i <= n.'],
  [/outside (the|a global|a local) array|is outside/, 'An array with n places has the places 0 to n - 1. There is no place n.', 'A loop needs i < n, not i <= n. Can the index be negative, or come from outside the program?'],
  [/but it has room for/, 'The text or data is longer than the place where it should go. In C nobody checks this for you.', 'A text needs one more byte for its end mark. Use snprintf(to, sizeof to, "%s", text) or fgets(): they stop in time.'],
  [/calls itself and never stops/, 'Every call needs a piece of the "stack", a memory of fixed size. A function that calls itself again and again uses it up.', 'A function that calls itself needs a check that ends it, and every call must come closer to that end.'],
  [/divided by zero/, 'A whole number cannot be divided by 0. The same is true for the rest: a % 0.', 'Where does the number under the line come from? An empty list has the length 0.'],
  [/does not fit into the type|too big for its type/, 'A type like int has room only for numbers of a certain size. An int goes from -2147483648 to 2147483647. After that the result is wrong, and nobody tells you.', 'Use long long or int64_t for big numbers, and make ONE side big before you calculate: (long long)a * b.'],
  [/^shifted by/, 'You can only move the bits of a number by less than its own size.', 'Use 1ULL << n for more than 31 bits.'],
  [/is gone when/, 'A normal variable of a function lives only until the function ends. Its address is worth nothing after that.', 'Give back a value and not an address, or make the memory with malloc(), or let the caller give you the place.'],
  [/^assert\(/, 'assert(…) means: "I am sure that this is true here". It was not true, so the program stopped itself on purpose.', null],
  [/abort\(\)/, 'abort() stops a program at once. Somebody wrote it, or a library found damaged memory.', null],
  [/a size is negative/, 'Sizes have no minus sign in C. A negative number becomes a gigantic size.', 'Was the size calculated, for example end - start? Can the first one be smaller?'],
  [/far too much memory/, 'malloc() was asked for more memory than a computer has. Often this is a negative number that became gigantic.', 'Where does the size come from? Check it before you use it.'],
  [/without giving back a value/, 'The function promises a value, but on this way it came to its end without a return. The caller then gets rubbish.', 'Every way through the function needs a return, also the one after the last "if".'],
  [/not made with malloc/, 'free() needs exactly the address that malloc() gave you.', 'Did you move the pointer, for example p++? Then keep the first address too. Memory that did not come from malloc() may not be given to free().'],
  [/closed pipe/, 'The program wrote to somebody who does not listen any more.', null],
];
const STATUS = {
  not_there: ['A std::optional is a box that can be empty. The program took the value out of an empty box. C++ does not check this for you, so it got rubbish.', 'Ask first: if (x) … or give a value for this case: x.value_or(0).'],
  used_before_set: ['A new variable in a function, and memory from malloc(), hold old rubbish until you put something in. So the result can be different each time.', 'Set it when you make it: int sum = 0;   Look also at an "if" that sets it only sometimes. calloc() gives you memory full of zeros.'],
  never_ends: ['A loop goes on as long as its check is true. Nothing in these lines makes it false.', 'Which variable should change in every round? Does it change, and in the right direction? Is there a ; directly after while (…) ?'],
  not_finished: ['A loop goes on as long as its check is true. In the time that I saw, nothing made it false.', 'Which variable should change in every round? Does it change, and in the right direction? Is there a ; directly after while (…) ?'],
  still_waits: ['The program is not broken by itself: it sleeps until something happens that did not happen.', 'Two threads that wait for each other never go on: take the locks everywhere in the same order.'],
  waits_for_input: ['The program reads from the keyboard, and nobody typed anything.', null],
  too_much_memory: ['Memory from malloc() stays yours until you give it back with free().', 'Does a loop ask for memory in every round? Does it ever end?'],
};
/** What the compiler says -> what it means */
const BUILD = [
  [/^expected ';'/, 'A line in C ends with a ; and here one is missing. The place is often at the END of the line before.'],
  [/^expected '\}'|extraneous closing brace|expected identifier or '\('/, 'The brackets { } do not fit together. One is missing or one is too much, often further up in the file.'],
  [/^expected '\)'/, 'A bracket ( was opened, but not closed.'],
  [/^expected expression/, 'Something is missing here, or there is one sign too much. Look at the sign directly before this place.'],
  [/use of undeclared identifier '(\w+)'/, m => `The compiler does not know the name "${m[1]}" here. Is it written differently somewhere else? Was it made inside other { }? Every variable needs its type first: int ${m[1]};`],
  [/undeclared (?:library )?function '(\w+)'/, m => `The compiler has not seen the function ${m[1]}() before this line. Put an #include for it at the top, or write the function above this line.`],
  [/'(.+\.h)' file not found/, m => `The compiler looked for the file ${m[1]} and did not find it.`],
  [/unknown type name '(\w+)'/, m => `"${m[1]}" is used like a type, but the compiler does not know it. Is an #include missing? A struct needs the word struct before its name.`],
  [/redefinition of '(\w+)'/, m => `"${m[1]}" is made two times in the same place.`],
  [/conflicting types for '(\w+)'/, m => `${m[1]} is written two times with different types. If you call a function before it is written, put a line with its head at the top.`],
  [/no member named '(\w+)'/, m => `This struct has no part with the name "${m[1]}".`],
  [/member reference type .* is a pointer/, 'This is a pointer to a struct. Use -> and not the point: p->name.'],
  [/member reference type .* is not a pointer/, 'This is a struct and not a pointer. Use the point and not ->: s.name.'],
  [/too (few|many) arguments/, m => `The function is called with too ${m[1]} values. Compare with the line where it is written.`],
  [/expression is not assignable|array type .* is not assignable/, 'On the left side of = must be a variable. A text is copied with strcpy() or snprintf(), and compared with strcmp().'],
  [/void function .* should not return|non-void function .* should return/, 'The type before the name of a function says what it gives back. void means: nothing.'],
  [/subscripted value is not an array/, 'x[ ] only works with an array or a pointer.'],
  [/indirection requires pointer/, 'The * before a name means "what it points to". This is not a pointer.'],
  [/cannot be represented|invalid operands to binary expression/, 'These two things cannot be put together with this sign.'],
];
// Functions of well-known libraries, by the beginning of their names
const LIBRARIES = [[/^curl_/, 'curl'], [/^SDL_/, 'SDL2'], [/^(initscr|endwin|printw|mvprintw|wrefresh|getch|noecho|cbreak)$/, 'ncurses'], [/^(deflate|inflate|compress|uncompress|gz\w+|crc32)/, 'z'], [/^sqlite3_/, 'sqlite3'], [/^(readline|add_history)$/, 'readline'], [/^(EVP|SHA\d|MD5|SSL|BIO|RSA)_/, 'ssl -lcrypto'], [/^png_/, 'png'], [/^(gl[A-Z]\w*)$/, 'GL'], [/^glfw/, 'glfw'], [/^mpz_/, 'gmp'], [/^cJSON_/, 'cjson'], [/^(InitWindow|DrawText|BeginDrawing|CloseWindow)$/, 'raylib'], [/^uv_/, 'uv'], [/^json_/, 'json-c'], [/^xml/, 'xml2']];

/** @returns {{means: string, check: string | null} | null} */
function explain(card, root) {
  const why = card.why || '', none = null;
  if (card.status === 'ok') return none;
  if (card.status === 'build_failed') return explainBuild(card, root);
  if (STATUS[card.status]) return { means: STATUS[card.status][0], check: STATUS[card.status][1] };
  if (!/^(crash|stopped_itself|too_big)$/.test(card.status)) return none;
  const x = MISTAKES.find(m => m[0].test(why));
  return x ? { means: x[1], check: x[2] === NULLS && card.stopped && PLUS.test(card.stopped.file) ? NULLS_PLUS : x[2] } : none;
}

function explainBuild(card, root) {
  const why = card.why, missing = /nobody wrote the function (\w+)\(\)/.exec(why);
  if (missing) {
    const f = missing[1], lib = LIBRARIES.find(l => l[0].test(f));
    if (f === 'main') return { means: 'Every C program starts in a function with the name main(). These files have none.', check: null };
    return { means: `A line calls ${f}(), but none of the files that were built holds this function.`, check: lib ? `${f}() is in a library. Tell the compiler its name: cj run main.c -l${lib[1]} --` : 'Is the name written in the same way everywhere? Is it in another .c file? Then name both files: cj run a.c b.c --' };
  }
  for (const [test, text] of BUILD) {
    const m = test.exec(why);
    if (!m) continue;
    const head = /'(.+\.h)' file not found/.exec(why), at = head && root ? findHeader(root, head[1]) : null;
    return { means: typeof text === 'function' ? text(m) : text, check: at ? `It is in the folder ${at}. Tell the compiler: cj run ${path.basename(card.stopped.file)} -I${at} --` : head ? 'If it belongs to a library, the package for programmers may be missing. On Ubuntu its name often ends with -dev.' : null };
  }
  return null;
}
function findHeader(root, name) {                              // looks only a few folders deep
  const look = (d, depth) => {
    if (fs.existsSync(path.join(root, d, name))) return d || '.';
    if (depth > 3) return null;
    let list = [];
    try { list = fs.readdirSync(path.join(root, d), { withFileTypes: true }); } catch { /* not for us */ }
    for (const e of list.slice(0, 300)) if (e.isDirectory() && !/^(\.|node_modules$)/.test(e.name)) { const x = look(path.join(d, e.name), depth + 1); if (x) return x; }
    return null;
  };
  return look('', 0);
}

// ---------------------------------------------------------------- what the normal compiler already warns about

// These say something about style, not about mistakes.
const QUIET = ['unused-parameter', 'unused-variable', 'unused-function', 'unused-but-set-variable', 'sign-compare', 'missing-field-initializers', 'unknown-pragmas', 'deprecated-non-prototype'];
const WARNINGS = [
  [/using the result of an assignment as a condition/, '= puts a value into the variable. To compare, write =='],
  [/non-void function does not return a value/, 'this function can come to its end without giving back a value'],
  [/format specifies type '(.+?)' but the argument has(?: underlying)? type '(.+?)'/, m => `the % part expects ${m[1]}, but the value is ${m[2]}`],
  [/more '%' conversions than data arguments/, 'there are more % parts than values'],
  [/data argument not used by format string/, 'there are more values than % parts'],
  [/(\w+) loop has empty body/, m => `the ${m[1]} ends directly with ; so the lines below do not belong to it`],
  [/if statement has empty body/, 'the if ends directly with ; so the lines below always run'],
  [/this 'if' clause does not guard|misleading indentation/, 'this line looks as if it belongs to the line above, but it does not. { } are missing'],
  [/variable '(\w+)' is (?:used )?uninitialized/, m => `${m[1]} is used before anything was put in`],
  [/variable '(\w+)' may be uninitialized/, m => `${m[1]} is not set on every way that leads here`],
  [/result of comparison .* is always (true|false)|always evaluate(?:s)? to '?(true|false)|always (true|false)/, m => `this check is always ${m[1] || m[2] || m[3]}`],
  [/incompatible (?:pointer types|integer to pointer|pointer to integer)/, 'a pointer and another type are mixed here. Is a * or & missing or too much?'],
  [/result of comparison against a string literal is unspecified/, '== compares the addresses of two texts. To compare the letters, use strcmp()'],
  [/address of stack memory associated with (?:local|stack) (?:variable )?'(\w+)'/, m => `${m[1]} is gone when this function ends, so its address is worth nothing`],
  [/array index (-?\d+) is past the end/, m => `the array has no place ${m[1]}`],
  [/division by zero|remainder by zero/, 'this divides by zero'],
  [/expression result unused/, 'this line calculates something and throws it away'],
  [/all paths through this function will call itself/, 'this function calls itself on every way, so it never ends'],
  [/unannotated fall-through between switch labels/, 'there is no break here, so the next case runs too'],
  [/sizeof.*(?:pointer|array function parameter)/, 'sizeof gives the size of a pointer here (8), not the size of the array'],
];
/** The output of clang -> the lines with a real warning, in simple words. */
function warnings(output, root) {
  const out = [], seen = new Set();
  for (const m of output.matchAll(/^(\S[^\n:]*):(\d+):\d+: warning: (.*?)(?: \[-W([\w-]+)[^\]]*\])?$/gm)) {
    const file = path.resolve(root, m[1]), key = `${file}:${m[2]}`, simple = WARNINGS.map(([t, w]) => { const x = t.exec(m[3]); return x && (typeof w === 'function' ? w(x) : w); }).find(Boolean);
    if (!simple || seen.has(key)) continue;                    // a warning that we cannot say in simple words is not shown
    seen.add(key);
    out.push({ file, line: Number(m[2]), text: simple });
  }
  return out;
}
const WARN = ['-fsyntax-only', '-Wall', '-Wextra', '-fno-caret-diagnostics', ...QUIET.map(q => '-Wno-' + q)];

module.exports = { explain, warnings, WARN };
