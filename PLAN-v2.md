# Plan, version 2: see what your code does, and find the bug fast

Written on 23 December 2026. This is the **main plan** since 23 December 2026 ("continue with all work"). Your first plan, `PLAN.md`, is unchanged (its two appendices are still used, see 4.8).

**New since then (you asked for all languages):** C++, Python, JavaScript and Java work on the same screen. See "Phase 6 and 8" below for how each one is built and how good it is. Phase 5 (servers, Redis, very long programs) is still open.

**Where we are (23 December 2026):** Phases 0 to 4 are built and tested, except the parts that need you: the name, Redis/cJSON/Lua (downloads), the speed test with friends, the video, and publishing.

**What I changed while building, and why:**

| In this plan | Now | Why |
|---|---|---|
| TypeScript | plain JavaScript, with types written as comments | no build step and nothing to install: `git clone`, and it runs |
| tree-sitter reads the C code | two small files of our own (`engine/source.js`, `engine/syntax.js`) | no download, no compiled part. They only have to understand single statements |
| LLVM tools read names and types | our own reader (`engine/elf.js`, `engine/dwarf.js`) | much faster, and only clang is needed |
| TanStack Virtual, dagre, Shiki | about 100 lines of our own | the whole extension is about 150 KB |
| Values of names like `token` and `key` are always hidden | `password`, `secret`, `api_key` and so on: always. `token` and `key`: only if the text looks like a secret | in C programs `key` and `token` are very often harmless (a dictionary, a parser). Hiding them all made the tool useless there. More names: `"hide"` in `journey.json` |
| With threads, only the main thread is shown | every thread has its own calls, and each sentence says which thread runs | crashes in other threads got wrong values before |
| Libraries of a project are not followed | `.so` files and plug-ins of the project are followed | real projects are often made of them |
| Phase after phase, with a "yes" between | Phases 0 to 4 in one go | you asked for it |

"Tested" means I ran it on this computer. "Not tested" means I only thought about it. The test code is in `prototype/one-run/`.

**The promise:** press Run. If the program fails, you see where it stopped, which value was bad, and the lines that value came through. If it does not fail, you can watch it run: every step, every loop round, every value that is passed on. No AI, no breakpoints, nothing leaves your computer.

---

## 0. What changed, and why

| Before | Now | Why |
|---|---|---|
| Choose one of four screens | **One screen in two homes:** inside VS Code and in the browser | The three panes (A) and the editor view (D) fit together. The code pane *is* the editor. |
| Only for errors | **Two uses:** "Find the bug" and "Watch it run" | You asked for it, and it needs the same recording. |
| Run the program again and again with a debugger (gdb), 5.9 runs on average | **Run it once and record everything** | Better results (see 3). Also no trouble with typed input, random numbers, or programs that send mail or write files. |
| "Never record everything in a big program" | This was only true for the debugger | gdb made about 1,150 steps in a second. Code that the compiler puts into the program writes 17 to 45 million events in a second. |
| gcc | **clang** (version 14 or newer) | gcc cannot report writes to simple local variables. Tested with two of its options. |
| "Born at" is one line | The card shows **the way of the value**, about 4 lines | In real code the first line on the card was the right one in only 9 of 26 tests. A single line would often be a false claim. |
| Compare only a good and a bad input | Also **"my code now" against "my code before the change"** | This found most of the bugs that the card missed. |
| Engine in Python | Engine in **TypeScript** | One language for the terminal, VS Code and the browser. Reading 4.2 million events took half a second. |

**Things I decided for you.** Change them if you do not like them: one screen, clang, TypeScript, C first, MIT licence, the order of the phases. **Still open:** the name (part 13).

---

## 1. The two uses

**Find the bug.** The program crashes, stops itself with an error message, never ends, or prints something wrong. The screen opens at the failure and shows the way of the bad value.

**Watch it run.** Nothing is wrong, or you only want to understand the code. The screen opens at the first line of `main`. You press → and see one step after the other.

Both use the same screen and the same recording. A beginner reads the sentence and presses Play. A developer uses the keys and clicks on values.

---

## 2. The screen

Open `mockups/one-screen.html` and try it. It has four real recordings: a sort, a tree, a crash, and a crash in a project with 236,470 lines. The switch at the top shows both homes.

| Part of the screen | What it shows | In VS Code this is |
|---|---|---|
| **Card strip** (top, only if something failed) | ● where the value was made → who gave it on → ✕ where it stopped | in the Data view |
| **Path** (left) | every function call, with what went in and what came out: `share_for("pune", 50) → 6` | a tree in the left side bar |
| **Code** (middle) | the function, the line of this step, values at the line ends, how often each line ran | **the normal editor.** We only add marks |
| **Data** (right) | arrays as boxes, lists and trees with arrows, name tags like `i` and `j` on the boxes | a view in the right side bar |
| **Sentence** (bottom) | one simple sentence: "5 is bigger than 2, so they change places." | a view in the bottom panel |
| **Rounds** (bottom) | one row for each loop round, one column for each value | same bottom view |
| **Timeline** (bottom) | the whole run as one bar. Red is the failure | same bottom view |

VS Code can put a view into the right side bar since version 1.106 (October 2025). In the editor, marks cannot be clicked, so the round buttons stand above the loop line, and "Who set this?" is in the box that opens when the mouse is on a value. I have not built the extension yet, so this part is not tested.

### Rules for a pleasant screen

1. The answer first, details after a click.
2. At most one red thing. Red is only for the failure, orange only for the way of the bad value.
3. Never only a colour. Always a colour, a sign and a word, because some people cannot tell red from orange.
4. Only what changed in this step is bright. Everything else is quiet.
5. Nothing moves by itself, except after Play.
6. Everything can be clicked. A value: who set it? A step: go to the line. A call: open it.
7. Everything works with the keyboard: ← → for steps, ↑ ↓ for rounds, Space for Play.
8. Simple words first, the technical word small beside it: "wrote through an empty pointer (NULL pointer)". So beginners learn the word and developers know it at once.
9. Never an empty screen. Build failed: show the compiler's message. No error: start at `main`. Trail lost: say so, and offer Compare.
10. Long things are cut: 20 boxes of an array, then "980 more".
11. In VS Code we use the colours of your theme. In the browser there is a light and a dark one.
12. Every click answers in less than 0.1 seconds. (The mockup needs 6 to 13 thousandths of a second for one step.)

---

## 3. What I measured

### Does the card show the right line?

I planted the bugs and wrote down the right line before each test.

| Test | Right line first | Right line on the card | Missed |
|---|---|---|---|
| **57 small programs, new way** (one run each) | 41 | 10 | 6 |
| only the 12 of them that it had never seen | 8 | 1 | 3 |
| 57 small programs, old way (gdb, 5.9 runs on average) | 20 | 20 | 17 |
| **26 bugs in 3 real Linux tools** (3,578 lines by other people), first try | 5 | 5 | 16 |
| the same 26 now, after I fixed general weak points | 9 | 9 | 8 |

Please read the last two rows carefully. **On real code that it has never seen, the first try found 10 of 26.** Small test programs are much easier than real code. The number 18 of 26 is after I learned from these tests, so it is not a fair "never seen" number. A fair one needs new bugs every time (part 11).

Two of the 26 are bugs that **nobody planted**: a Linux build tool (`asn1_compiler.c`) writes outside its array for a very dense input file, and reads outside its array for an empty one. Both are in the version from Linux 6.17 and in the one from Linux 7.0.

### What decides if it works

| What happened | 57 small programs | 26 in real code |
|---|---|---|
| The program crashed or stopped itself | 30 of 31 on the card | **18 of 21** on the card |
| It printed something wrong | 19 of 23 on the card | **0 of 5** |
| Never ends, or a value was never set | 2 of 3 on the card | no test |

A card has 3 different lines on average for the small programs and 4 in real code. The longest had 12.

So the card is good for crashes, and weak for "wrong result" in real code. This is normal: if one of 1,000 decisions was wrong, the recording alone cannot know which one *you* did not want. For these bugs there are Compare and Watch.

### Compare: my code before and after a change

I took the 8 real-code bugs that the card missed, ran the program before the change and after it with the same input, and looked for the first difference.

- 5 of 8: exactly the right line
- 1 of 8: one line beside it
- 2 of 8: a later line

This is the easiest case, because the only change was the bug. But it is also the most usual question: "It worked yesterday. What broke it?"

### False alarms

Healthy programs must get "no error". 13 of 13 healthy unusual programs and 2 of 2 healthy real tools were clean. My first version gave false alarms on both real tools. The reason was a bad rule, see part 10.

### Speed and size

| What | Result |
|---|---|
| Two programs that only calculate (the worst case) | 36 to 130 times slower while recording |
| The same with the light recorder (only calls and decisions) | 3 to 5 times slower |
| Normal small programs and the real tools | most runs 10 to 500 ms, feels instant |
| Recording file | 24 bytes for each event. It keeps the last 4.2 million events (100 MB) |
| Opening a full recording with TypeScript/JavaScript (Node) | 0.45 seconds. 100,000 questions "who wrote this last?" took 0.24 seconds |

### A very big project

I made a C project with 303 files and 236,470 lines and planted one bug.

| What | Result |
|---|---|
| Build | 11 s normal, 20 s with the recorder |
| Build again after changing one file | about 3 s |
| Failing run | 0.05 to 0.07 s, 49,210 events |
| Card | crash in `finish.c:7`, value made in `part.c:6`, passed on in `part.c:14`. Correct |
| Compare with an input that works | 0.05 s, points to `part.c:5`, the planted `if` |
| Path | 6 calls open, 356 other calls in 143 files closed |

This project is made by a script, so it is simpler than a real one. Redis and Lua are not tested with the new way yet.

---

## 4. How it works inside

```text
your code ──> 1. build with cj-cc ──> 2. run ONCE ──> run.rec ──> 3. read it
                                                                    ├──> CARD      (if it failed)
                                                                    ├──> PATH, STEPS, ROUNDS
                                                                    └──> DATA picture (only for the step you look at)
run.rec of before ──────────────> 4. compare ──────────────────────────> FIRST DIFFERENCE
```

### 4.1 Build: `cj-cc`

`cj-cc` stands in for the C compiler. It calls clang and adds some flags. So every build system works without changes: `make CC=cj-cc`, or `cmake -DCMAKE_C_COMPILER=cj-cc`. Both tested.

The flags do three things:

- keep names and line numbers (`-g -O0`)
- stop at the exact line of a memory error (`-fsanitize=address,undefined`)
- call our recorder before every read and write, at every decision, and at every function (`-fsanitize-coverage=trace-loads,trace-stores,...` and `-finstrument-functions`)

The normal build is never touched. CMake gets its own build folder. For a Makefile that builds beside the sources, we copy the source files into `.journey/build` and build there. (The copy is not built yet.)

### 4.2 Run once: the recorder

A small piece of C is linked into the program. For each event it writes 24 bytes: which place in the code, which address, which value. It writes into a file in memory, so **the recording survives a crash** and even a hard kill. Tested.

- The file is a **ring**: when it is full, the oldest events are overwritten. So a long run never fills the disk.
- The **last-writer table** remembers for every place in memory who wrote it last. So the birth of a value is found even if it happened long ago. Tested: a bad value was made at event 26 of 72 million, and the card still showed the right line.
- Library functions that fill memory (`strcpy`, `scanf`, `fread` and so on) are recorded too. The list is a data file, so other people can add functions easily.

### 4.3 Three levels

| Level | When | What you get |
|---|---|---|
| **Full** | always first | everything |
| **Light** | the program is too slow with full recording (the tool asks you) | path, loops and decisions, no values |
| **Look closer** | you click a call in a light recording | the program runs again and records only this call. Needs a program that does the same thing twice |

Full is tested. For light I measured only the speed. "Look closer" is not built.

### 4.4 Read it

One pass over the events makes the list of steps, calls and loops. A **picture of the data is made only for the step you look at**. My test code made every picture at the start, and that was too slow for a list with 3,000 items.

Names and types come from the compiler (this is called DWARF). We start with the tools that come with clang. Later we can use a ready library (gimli) so that nothing else must be installed.

### 4.5 The card: walk back

1. **What stopped the program?** The checker's report, a signal, `abort`, a failed `assert`, or an error message with an exit code that is not 0.
2. **Which value was bad?** The value that this line read. If the program stopped itself, the values in its last check.
3. **Who wrote it?** Ask the recording. No guessing, no second run.
4. **Go on:** was it copied, given as an argument, given back by a function, calculated? Then follow the parts.
5. **Stop** when the value was really made: a fixed number, a library function, never set.
6. Also show **the `if` that let this line run.** Often that is the wrong line.

Rules that I learned from real code:

| Rule | Why |
|---|---|
| Small complaints of the checker are notes, never "the failure" | A real, healthy tool adds 1 to an empty pointer. It is not correct C, but nothing breaks. |
| "I did not see who set it" is not "it was never set" | Library functions can set things that we do not see. Say "filled by `fstat()`". Before we say "never set", clang's second check (MemorySanitizer) must agree. |
| "Outside the array" always shows two things: where the room was made, and where the index was made | In real code each of them was the wrong one sometimes. Go through helpers like `xmalloc` to the size. |
| Do not blame memory that is not from the program | My test code once said the *output file* was the bad value. That is a false claim. |
| If the value that was printed cannot be found, say "I lost the trail here" | Then show only why this line ran, and offer Compare. |
| A field that was never written: show where the memory was made, **and all lines that would set this field** | Idea, not built. It would help with a forgotten assignment. |

### 4.6 Watch: no error

The same recording, other questions:

- **Rounds:** what was different in each round of the loop?
- **What is passed on?** Each call shows arguments and result.
- **Who set this?** (back) and **Where was it used next?** (forward, not built)
- **Why did this line not run?** Click a grey line. The tool shows the decision that went the other way. (Idea, not built)
- A loop with a million rounds shows the first 3, the last 3, and the rounds where something new happened. (Idea, not built)

The sentences are made by fixed patterns, for example: *"{a} is bigger than {b}, so they change places."* If no pattern fits, it says only what changed: *"total: 40 → 65"*.

### 4.7 Compare: three ways

| Button | Two runs | Good for |
|---|---|---|
| **With my last version** | the code from your last git commit and the code now, same input | "it worked yesterday" |
| **With an input that works** | same code, two inputs | "only this customer fails" |
| **With an older run** | a saved recording and a new one | "sometimes it fails" |

It walks through both runs at the same time and stops at the first difference. Both sides are shown.

- For Compare the recorder must keep the **beginning** of the run, not the end. Tested.
- The two inputs should be as similar as possible, for example the same length. If not, the first difference is only a loop that counts letters.
- Sometimes both runs take the same way and only values are different. Then say so and compare the values.
- The old version is built in `.journey/`, never in your folder. Your files and your git state are not touched. (The comparing is tested. Taking the old code out of git is not built.)

### 4.8 If clang cannot build the project

Then we use the engine from the old plan (gdb, Appendix A in `PLAN.md`). It is slower and weaker, but it works with gcc. The card must say which engine was used.

### 4.9 Who decides what? No AI

| Question | Answered by |
|---|---|
| Where did it stop? | the checks that the compiler puts in |
| What are the names, types and lines? | the compiler's own notes |
| Which value, who wrote it, when? | the recording |
| Which value to follow next? | fixed rules, tested with 57 + 26 bugs |
| The sentences | fixed patterns |

So the same run always gives the same answer. **Later, and only if you want:** a button "Copy card" and an MCP server (a standard way to give tools to an AI), so an AI can read the card. The tool never needs it.

---

## 5. All endings of a run

| Ending | What you see | State |
|---|---|---|
| Crash or memory error | card | tested |
| The program stops itself (`abort`, `assert`) | card, starts at the check | tested |
| It prints its own error and ends with code 1 | card, starts at the last check | tested, found 3 of 4 |
| Wrong result | you type the right result, then card or "trail lost" + Compare | tested, weak in real code |
| Never ends | after 10 seconds: the loop that repeats and the values that never change | tested |
| Waits for your input | must **not** be called "never ends" | not built |
| Function calls itself for ever | the first call and its values | tested |
| Value used before it was set | card, after the second check | half. The card found 2 of 3. clang's second check found 3 of 3, but it is not built into the tool yet |
| Memory not given back | a small grey note, not red | clang's checker finds it, not on the card yet |
| Build failed | the compiler's message, with a click to the line | not built |
| No error | Watch | tested |
| Fails normally, but not in our build | say it honestly: "In the checked build the error does not happen" | not built |

---

## 6. Special cases

| Case | State |
|---|---|
| Input from a pipe, from a file, as arguments | tested |
| Program asks questions in a real terminal | tested |
| Threads | runs correctly. Steps only for the main thread |
| `fork` (the program makes a copy of itself) | tested. Only the first one is recorded |
| Program starts another recorded program | **trap:** both write into the same file. Add the process number to the file name. Not fixed in the test code |
| Signals, `longjmp`, `goto`, macros, `qsort` with own function | tested |
| Unions, bit fields, enums, global variables | tested |
| Other alphabets in text, folder names with spaces and Hindi letters | tested |
| Two runs at the same time, hard kill | tested |
| Never-set values inside a copied struct | missed by the card, found by clang's second check |
| Many statements on one line, `return a + b;` | the line is right, the part of the line is not always |
| Libraries without source code | shown as one closed step with their name |
| Own memory manager (for example in Redis) | build it with the normal `malloc`. Not tested with the new way |
| Assembler code, code made at run time | not visible. Say so |
| C++ | small test ran correctly after one flag was changed (`-finstrument-functions-after-inlining`). Names and types need work |
| Windows | through WSL. It should work, because we need no debugger. Not tested |
| Mac | needs work: the Mac linker has no `--wrap`. Not tested |
| ARM processors | not tested |

---

## 7. Files

**`journey.json`**: how to build and run this project. The tool guesses it, you can correct it. **It holds commands, so the tool shows them and asks before the first run.**

```json
{
  "name": "bill",
  "language": "c",
  "build": "make CC={cc}",
  "run": "./bill {input}",
  "send": null,
  "own": ["src/**"],
  "skip": ["deps/**"],
  "stop_after_seconds": 10,
  "hide": ["password", "token", "secret", "key"]
}
```

**`run.rec`**: the recording, in a compact form that only our reader reads. It starts with a version number.

**`card.json`**: the card. For the terminal, for tests, and for other tools.

```json
{
  "version": 2,
  "status": "crash",
  "input": ["butter"],
  "stopped": { "file": "list.c", "line": 20, "text": "prev->next = p->next;", "why": "wrote through an empty pointer" },
  "bad": [ { "name": "prev", "value": "NULL" } ],
  "chain": [ { "file": "list.c", "line": 17, "text": "Item *prev = NULL;", "why": "set here", "made": true } ],
  "trail": "complete",
  "expected": null,
  "printed": null,
  "notes": [],
  "engine": "clang 18.1.3, full",
  "sources": { "list.c": "a41f..." }
}
```

`status`: `crash`, `stopped_itself`, `wrong_output`, `never_ends`, `waits_for_input`, `used_before_set`, `build_failed`, `ok`. `trail`: `complete` or `lost`. `sources` holds a fingerprint of each file, so the tool can say "this run is from older code".

**One door for all languages.** The screen never reads `run.rec` itself. It only asks these questions. Python later answers the same questions from its own recording, and the screen stays the same.

```ts
interface Run {
  card(): Card
  stepCount(): number
  step(n: number): Step            // file, line, call, sentence, what changed
  picture(n: number): Picture      // made only when it is shown
  calls(parent: number): Call[]    // loaded only when you open them
  rounds(loop: number): Round[]
  whoSet(place: Place, n: number): number | 'lost'
}
```

---

## 8. Parts and folders

```text
PLAN-v2.md  CLAUDE.md  README.md  LICENSE  CONTRIBUTING.md  SECURITY.md
recorder/      cj-cc and the C recorder that is linked into the program
engine/        TypeScript: read the recording, names and types, card rules, compare
viewer/        TypeScript: the screen. No big framework, draws only what is visible
extension/     the VS Code extension. It only shows things, the engine does the work
cli/           the command "cj"
knowledge/     data files: library functions, sentence patterns
tests/bugs/    the 57 programs, plus never_seen/
tests/odd/     the 15 unusual programs
tests/real/    scripts that plant bugs in real programs
```

```bash
cj doctor                                  # is clang there? which version? what is missing, and how to fix it
```

```bash
cj run ./bill butter                       # build, run once, print the card or "no error"
```

```bash
cj open                                    # show the last run in the browser
```

```bash
cj compare --before HEAD ./bill butter     # my code now against my last commit
```

```bash
cj compare --good bread --bad butter ./bill
```

```bash
cj forget                                  # delete all saved recordings
```

---

## 9. Open source parts we can use

| Part | For what | Licence |
|---|---|---|
| clang and its checkers | build, recording, stopping at the right line | Apache 2.0 with an exception |
| [tree-sitter](https://github.com/tree-sitter/tree-sitter) + [its C grammar](https://github.com/tree-sitter/tree-sitter-c) | understand a line of code (what is an argument, what is an index) instead of text search | MIT |
| [TanStack Virtual](https://github.com/TanStack/virtual) | very long lists, draws only the visible rows | MIT |
| [dagre](https://github.com/dagrejs/dagre) | places boxes and arrows | MIT |
| [Shiki](https://github.com/shikijs/shiki) | code colours in the browser, the same as in VS Code | MIT |
| [gimli](https://github.com/gimli-rs/gimli) | reads names and types, later | MIT or Apache 2.0 |
| [VS Code icons](https://github.com/microsoft/vscode-codicons) | icons | CC-BY 4.0, say where they are from |
| [rr](https://github.com/rr-debugger/rr) | an extra way for programs with many threads, later | MIT |

**Look, learn, but do not copy code** into an MIT project: Debug Visualizer (GPL-3.0), uftrace (GPL-2.0), Seer (GPL-3.0), CodeTracer (AGPL).

Ask before adding each one. The first version needs only clang and tree-sitter.

---

## 10. Traps I already fell into

Put a test for each one. The traps of the gdb engine are in part 8 of `PLAN.md`.

| Trap | Answer |
|---|---|
| **The tool asked a server on the internet.** Ubuntu sets `DEBUGINFOD_URLS`, and the LLVM tools use it. Reading took 10 seconds more each time, and it breaks our promise "nothing leaves your computer". | Always set it to empty, for the program and for the reader. |
| Values of the round before were still shown in the next round. | A variable inside `{ }` is "not set yet" when the block starts again. |
| Short time limit: a slow recorded program was called "never ends". | Count the time of the normal program, not of the recorded one. |
| `strcpy` was shown as "strcpy was changed". | Say which argument it filled. |
| Our recorder's own memory was taken for the program's. | Only blocks that were made in own files count. |
| `bsearch` calls our function. The tool thought the value came from our function. | If the line calls a library function, the value is from the library. |
| The check that ran last is not always the one that stands above (`goto`). | Take the last decision from the recording, not from the text. |
| The recorder records itself. | A flag "I am busy" for each thread. |
| `snprintf` calls itself in the wrapper, for ever. | Call the version with `v` (`vsnprintf`). |
| Data in the page can hold `</script>`. | Change `</` to `<\/`. |

---

## 11. Phases

One phase at a time. After each one I stop and wait for your "yes".

### Phase 0. The base

**Do:** choose the name. Make the git repository, licence, `CLAUDE.md` (short), the folders, and tests that run by themselves on GitHub. Write `cj doctor`. Move the 57 + 15 test programs. Test the prototype on Redis, cJSON and Lua (I will ask before each download and tell you the size).
**Done when:** `npm test` prints the score table, and it is as good as in part 3. We have an honest first number for Redis, cJSON and Lua.
**You test it:** run `cj doctor` on your computer and on one friend's computer.

### Phase 1. The card in the terminal

**Do:** write the recorder and the engine again as clean code with small functions. Use tree-sitter instead of text search. Build in the second check for values that were never set. Endings from part 5: crash, stopped itself, wrong output, never ends, waits for input, build failed, no error.
**Done when:**
- at least 41 of the 57 small programs have the right line first, and at least 51 have it on the card
- all healthy programs say "no error"
- a small program needs less than 1 second, from Enter to the card
- 10 **new** bugs in real code, first try: write the number into the README, good or bad

**You test it:** take an old homework in C with a bug, and run `cj run`.

### Phase 2. The screen in the browser

**Do:** build the screen from the mockup as real code, with both uses, Find and Watch.
**Done when:** Sort, Tree, Bill and the big project open in less than 2 seconds. A recording with 10,000 calls scrolls smoothly. Everything works with the keyboard, in light and dark, and on a narrow window.
**You test it:** the speed test in part 12. **This is the decision point.** If people are not clearly faster with it, we stop and think again before we build the extension.

### Phase 3. VS Code, then publish 0.1

**Do:** the extension from part 2, README, a 15-second video, a demo page in the browser that works without installing.
**Done when:** a new person installs it in a clean VS Code, opens a C folder, presses Play and sees the card in less than 2 minutes, without help.
**Then publish.** Do not wait for more.

### Phase 4. Compare

**Do:** with my last version, with an input that works, with an older run.
**Done when:** it shows the right line for at least 5 of the 8 bugs in part 3, and the tool never touches your files or your git state.

### Phase 5. Big and long-running programs

**Do:** light recording, "look closer", servers (start, send one request, stop), search in the path, only own folders recorded.
**Done when:** it works on Redis and on one project that we have never seen before. Write down what fails.

### Phase 6. Python: built, and JavaScript, Java and C++ too

| Language | Recorder | First try on 10 new programs | All small programs |
|---|---|---|---|
| Python | changes the program in memory while it is loaded (not `sys.monitoring`: that shows lines, but not the values inside a line) | 7 of 10 | 48 of 71 first, 1 missed |
| JavaScript | the same way, with our own reader of the language | 7 of 10 | 73 of 90 first, 2 missed |
| Java | a changed copy, compiled with the compiler of Java itself | 7 of 10 | 63 of 82 first, 4 missed |
| C++ | the C recorder, plus names, containers and exceptions of C++ | not measured again | 16 of 28 first, 5 missed |

Three languages share one engine (`engine/tape/`). A new language needs only a recorder and a file with its words.

Added on 24 December 2026 (all numbers and all open points: `docs/WEAK-SPOTS.md`):

- Compare for Python, JavaScript and Java. In real programs the right line was first in 40 of 41 wrong results (first try on 21 new ones: 18).
- "This is wrong. Why?" and "Why did this line not run?", for Python, JavaScript and Java. First try on 20 wrong results in real programs: 10 right lines. After we repaired what it showed: 13.
- 25 December 2026: the same two questions for C and C++. Real C programs: first try 7 of 44 right lines, after the repair 4 of 20 on bugs that we kept unseen. The way to the right line exists for 36 of 44, but the right button is hard to choose. Compare stays the stronger tool for C.
- 25 December 2026: the calm screen. First only the answer and one main button, "Explore the run" opens the rest, in the colours of VS Code. Not tested with real people yet.
- Files with tests (`pytest`, `unittest`, `node --test`): only the first red test is recorded.
- TypeScript with Node.js 22.18 or newer, also `enum`.
- The changed Python code is kept, so a big project starts faster.

The first plan for this phase was:

**Do:** a recorder with `sys.monitoring` (Python 3.12 or newer) that answers the same questions as in part 7. The screen stays the same.
**Done when:** at least 7 of 8 Python programs give the right line. Most people who may like this project use Python, so this step matters for downloads.

### Phase 7. For AI tools (only if you want)

**Do:** "Copy card" and an MCP server.

### Phase 8. More

Mac, ARM, Windows, Go. One at a time. (C++, JavaScript, TypeScript and Java are done, see phase 6.)

### How we test honestly

- Write the right line down **before** the first run.
- Bugs in `tests/bugs/never_seen/` are used only once for a score. After that they are normal tests, and somebody writes new ones. A friend is better than us.
- Count three numbers: right line first, right line on the card, **and false claims**. A false claim is worse than "I do not know".

---

## 12. Is it really faster?

1. Take 10 bugs that your friends have not seen.
2. Each friend finds 5 with the normal VS Code debugger and 5 with our tool. Mix which ones.
3. Stop the time until they show the right line.

**Goal:** the right line in less than 30 seconds for at least 8 of 10 bugs, and clearly faster than the normal debugger.

---

## 13. GitHub, downloads, resume

Nobody can promise stars. These things help most:

- The first screen of the README: one sentence, the 15-second video, one install line, a link to the demo page.
- A table "what it cannot do". Developers trust honest tools.
- Easy first tasks for helpers: add a library function, a sentence pattern, or a planted bug. All of these are data files, no deep knowledge needed.
- Publish in the VS Code Marketplace **and** on Open VSX (for Cursor, VSCodium and others).
- Then show it on Hacker News and in the C groups on Reddit.

**For your resume** the measured numbers are strong even with few stars: "57 planted bugs, 26 bugs in real code, project with 236,470 lines, no AI". Another strong point: the two bugs in the Linux tool. I did not check if somebody has already repaired them in the newest Linux code. If not, you can send a fix.

**The name.** "Code Journey" is taken in the VS Code Marketplace, on npm and on PyPI. Names that looked free on 22 December: **BornAt** (my favourite), BugBorn, Bug Origin. The tool now also shows programs without bugs, so a name about watching would fit too. Check it again before Phase 0 ends.

**Rivals.** [CodeTracer](https://github.com/metacraft-labs/codetracer) is the nearest one and also finds where a value came from. Look at it again before each release. Do not say "first" or "only". What we can say: *"Press Run on a normal C program and see what happened. No breakpoints, no AI, free."*

---

## 14. Safety

- The tool starts real programs. Only in trusted folders, and only when you click.
- `journey.json` holds commands. Show them and ask before the first run, and again when they change.
- A recording holds everything the program read, **also a password that was typed in** (tested). So: the file can be read only by you, values of names like `password`, `token`, `secret`, `key` are hidden, and before a recording is shared the tool warns.
- Environment variables are not in the recording (tested).
- Everything stays on the computer. No upload, no statistics. See the first trap in part 10.
- `.journey/` goes into `.gitignore` by itself. `cj forget` deletes everything. Recordings older than 7 days are deleted.
- Values can hold HTML. Always show them as plain text, and use a strict content policy in the webview.

---

## 15. Not now

- a separate desktop app
- steps of other threads
- changing values while the program runs
- a cloud service or accounts
- the whole project as one giant graph (nobody can read it)

---

## 16. My own instructions (write here)

If something here is different from the rest of the file, this part wins.

-
-
-

## 17. Rules for Claude Code

1. Use very simple English. When you use a technical word for the first time, explain it in one line.
2. Before each step, say what you will do and why.
3. Do one phase at a time. Stop after each phase and wait for my "yes".
4. Run the tests yourself and show me the result. Never say "it works" if you did not run it.
5. This is a real product that will go public. Write clean code and tests, not a quick demo.
6. Ask me before you install something big, delete files, or push to GitHub.
7. Make small commits with clear messages.
8. When you show me a file, show the full file, not pieces.
9. If a fact in this plan is wrong or old, tell me. Do not follow it blindly.
10. The tool shows facts. It must never guess. If it does not know, it must say "I lost the trail here".
11. When the whole project is done, make one file `LEARN.md` with all terms explained, all interview questions and all scenario questions about this project.

---

## 18. New words

The other words are in part 14 of `PLAN.md`.

| Word | Meaning |
|---|---|
| clang | a C compiler, like gcc |
| Compiler | the program that turns your code into a program that can run |
| Linker | the last step of the build: it puts all pieces into one program |
| Event | one small thing that happened, for example "line 7 wrote 0 into n" |
| Recording | all events of one run, in one file |
| Ring | a file of fixed size. When it is full, the oldest part is overwritten |
| Last-writer table | for every place in memory: who wrote here last? |
| Round | one time through a loop |
| Decision | an `if`, `while`, `for` or `switch` that goes one way or the other |
| Library function | a function that you use but did not write, for example `printf` |
| DWARF | the compiler's notes about names, types and lines |
| Side bar, panel | the areas beside and below the editor in VS Code |
| CodeLens | a small line of buttons above a line of code in VS Code |

---

## 19. Sources

- clang's recording option (`trace-loads`, `trace-stores`): https://clang.llvm.org/docs/SanitizerCoverage.html
- It was added in November 2021, during the work on clang 14: https://lists.llvm.org/pipermail/all-commits/Week-of-Mon-20211108/067722.html (the version number is my conclusion from the date)
- Views in the right side bar of VS Code: https://github.com/microsoft/vscode-docs/blob/main/release-notes/v1_106.md
- CodeTracer: https://github.com/metacraft-labs/codetracer
- Undo in VS Code: https://undo.io/resources/time-travel-debug-vscode-extension/
- Licences were read on GitHub on 23 December 2026. Check them again before you add a part.
- All test numbers are my own, from this computer (Intel i5-13420H, Ubuntu, clang 18.1.3).
