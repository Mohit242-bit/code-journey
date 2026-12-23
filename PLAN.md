# Code Visualiser: see the path of your code and find the bug fast

Working name: **Code Journey**. Plan for Claude Code. Written on 22 December 2026.

**The promise:** you give the input that fails. In a few seconds you see the red place, the bad value, and the line where that bad value was born.

---

## 0. How to use this file

1. Make a new empty folder, for example `code-journey`.
2. Put this file in the folder and name it `PLAN.md`.
3. Write your own wishes in the part "My own instructions" just below.
4. Open a terminal in the folder, start Claude Code (`claude`), and paste this first message:

```text
Read PLAN.md fully. Then:
1. Tell me in very simple words what we will build, and what is not clear to you.
2. Make a short CLAUDE.md (under 150 lines) with the rules from "Rules for Claude Code"
   and the commands to build and test. Do not copy the whole plan into it.
3. Do only Phase 0. Then stop and show me how to test it.
```

5. When a phase is done and you have tested it, write: `Do the next phase from PLAN.md. Stop after it.`

**Why two files?** Claude Code reads the file `CLAUDE.md` at the start of every session. Its guide says to keep that file under 200 lines, because long files are followed less well. So the short rules go in `CLAUDE.md`, and this big plan stays in `PLAN.md`.

## My own instructions (write here)

If something here is different from the rest of the file, this part wins.

-
-
-

## Rules for Claude Code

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

## 1. The idea

Today, when a program fails, a developer reads the error, puts breakpoints, runs again, steps line by line, and looks at values. This takes long, because the line that **breaks** is often not the line that is **wrong**. The bad value was made earlier, in another file.

The tool does this walk for you. It answers four questions, in this order:

1. **Where did it stop?** (red)
2. **Which value was bad?** For example, a pointer that points to nothing.
3. **Where was this value born?** File and line.
4. **Which path did the input take to get there?** File by file.

After that you can click any place in the path and see the data there: arrays, lists, and where every pointer points.

**Extension or desktop app?** An extension for VS Code is possible, so we build that. The same screen is one web page, so it also opens in a normal browser. We do not need a separate desktop app.

**First language: C.** It has the hardest bugs (pointers, memory), and the tests below were done with C. Python comes second. Other languages come later.

---

## 2. Does it exist already?

I checked GitHub, the VS Code Marketplace and Hacker News on 22 December 2026. Parts of the idea exist. I did not find one tool that has all of it.

| Tool | Size | What it does well | What is missing for our idea |
|---|---|---|---|
| [CodeTracer](https://github.com/metacraft-labs/codetracer) | 1,315 stars | Records a whole run. Can jump to the place where a value changed last. **The nearest rival.** | Inside VS Code it could record only Ruby when I checked. No "bug card" as the first screen. |
| [debug-graph](https://github.com/K0IN/debug-graph) | 10 stars | VS Code, 9 languages. Draws the chain of calls when you stop at a breakpoint. Has tools for AI. | You must choose the breakpoint. No birth place of a bad value. No good run against bad run. |
| [Undo](https://undo.io/resources/time-travel-debug-vscode-extension/) and Pernosco | paid | Go back in time in C and C++ programs. | Not free. Made for experts. |
| [rr](https://github.com/rr-debugger/rr) | 10,797 stars | Free. Records a Linux program and plays it back exactly. | Only text, no pictures. We can use it inside our tool later. |
| [Debug Visualizer](https://github.com/hediet/vscode-debug-visualizer) | 8,176 stars | Draws one data structure at a breakpoint. | No path. Last change to the code was in March 2025. |
| gdbgui, Seer, gdb-frontend | 10,371 / 3,468 / 3,032 stars | A window for the debugger gdb. | You still search by hand. |
| Python Tutor | well known | Draws small programs step by step. | Not for real projects. |
| Python Execution Visualizer, Code Time Traveler, Trace | 2,456 / 179 / 1 installs | Small VS Code extensions. | Small, mostly Python. |
| ChatDBG | 1,125 stars | AI inside a debugger. | No picture of the path. |

**Our gap:** the bug card first, the birth place of the bad value **without recording everything**, the path file by file, pictures of the data, and good run against bad run. All free, inside VS Code.

**Risk:** CodeTracer could add this. Look at its page again before Phase 0 and before the release.

---

## 3. What I already tested

I wrote a small test engine (Appendix A) and tried it on 22 December 2026. **I planted all these bugs myself.** Real bugs can be harder.

### Can it find the line where the bad value was born?

| Test | Result |
|---|---|
| 10 small C programs, one bug in each. I made the rules with these programs. | 10 of 10, 0.6 to 3.3 seconds each |
| 10 new small C programs, rules not changed | **7 of 10 on the first try.** All 10 after three small rule fixes. |
| Redis 7.2.5, a real database with 148,874 lines of C. The program crashed in `object.c`. The wrong line was in another function, 8 steps back through 3 files. | Exact line in **1.2 seconds**, 3 of 3 times |
| cJSON, a real library, 2 bugs | First try: 1 line and 3 lines beside the bug. Exact line after two new rules. |
| Lua 5.4.7, a real programming language with about 26,000 lines, 3 bugs | **0 of 3.** One time it stopped in the right function, but did not find the right line. One time the bad pointer had no name in the code. One time Lua printed with a function that my tool does not know yet. |

So the method is strong on normal C code and weak on difficult code like Lua, which is full of macros. This is why the tool must also show the path and the data, and must say "I lost the trail here" when it does not know.

### Good input against bad input

I ran the changed Redis two times: once with an input that works, once with an input that fails. The tool only wrote down the function calls.

- Good input: 337 calls. Bad input: 192 calls.
- The first 155 calls were the same. The first difference was **inside the wrong function**.
- Comparing took 0.08 seconds.

This way does not need the names of variables. So it can still help when the walk back gets lost. Both must be in the tool.

### Speed of recording

| Way | Speed |
|---|---|
| Our step recorder inside gdb (Appendix B), all values, C, normal debug build | about 1,150 steps per second |
| The same recorder on the checked build (see 5.1) | about 200 steps per second |
| The same work through DAP (the normal way VS Code talks to debuggers), C | about 250 steps per second |
| Through DAP, Python | 3 to 4 steps per second, too slow |
| Only function calls, Redis under full load | 30,722 commands per second became 22,447 |

**Lesson:** never record everything in a big program. Run it again and look at one place. This was the most important result.

---

## 4. What the user sees

One screen. The bug card is always on top.

```text
+----------------------------------------------------------------------------------+
| Input: [ butter       ] [Run]     Input that works: [ bread ] [Compare]          |
+----------------------------------------------------------------------------------+
| STOPPED    list.c:20   prev->next = p->next;      wrote through an empty pointer |
| BAD VALUE  prev = NULL                                                           |
| BORN AT    list.c:17   Item *prev = NULL;                 [Go there] [Copy card] |
| PATH       main > remove_item                                                    |
+----------------------+---------------------------------+-------------------------+
| main.c               | list.c   remove_item()          |  p                      |
|  main                | 17  Item *prev = NULL;   (born) |  |                      |
|   item_new  x3       | 18  for (p = *head; p; ...)     |  v                      |
|   list_add  x3       | 19    if (strcmp(...) == 0) {   |  [butter | 90 | 3]      |
|   list_total         | 20      prev->next = p->next; X |       | next            |
|   discount           |                                 |       v                 |
| list.c               | values: name = "butter"         |  [bread  | 25 | 2]      |
|   remove_item   RED  |                                 |  prev --> nothing (red) |
+----------------------+---------------------------------+-------------------------+
| [First] [Previous] [Next] [Jump to error] [Who set this value?]     step 66 / 66 |
+----------------------------------------------------------------------------------+
```

**Left: the path.** A tree of function calls, sorted by file. Red means it failed here. Orange means it touched the bad value. Grey means closed. You click a line to open it.

**Middle: the code.** The clicked function. Lines that ran have a colour. Values stand at the end of the line.

**Right: the data.** Arrays are boxes with numbers. A struct is a card. A pointer is an arrow. Three special signs:

- pointer to nothing (NULL): red end
- memory that was given back (freed): red stripes
- a variable that is not set yet: grey, with the words "not set yet"

**Bottom: buttons.** Next, Previous, Jump to error, and "Who set this value?". The last one works on any value you click.

### Three kinds of bugs

| Kind | How the tool begins |
|---|---|
| **Crash** | It starts at the line that failed. |
| **Wrong output** | You type the right output. The tool starts at the line that printed the wrong one. |
| **Never ends** | It stops after some seconds (default 10). It shows the loop or function that repeats, and the values that never change. |

---

## 5. How it works inside

```text
your code ──> 1. checked build ──> 2. catch the failure ──> 3. walk back ──> BUG CARD
                                                       └──> 4. function calls ──> TREE
                              click on a function ─────────> 5. look inside ──> DATA
                              give a good input ───────────> 6. compare ─────> FIRST DIFFERENCE
                                                       └──> 7. short text ───> AI (Claude Code)
```

### 5.1 The checked build

Many C bugs do not crash. In my test, 6 of the first 10 buggy programs ended normally and were simply wrong. So we build the program with extra checks:

```bash
gcc -g -O0 -fno-omit-frame-pointer -fsanitize=address,undefined -fno-sanitize-recover=undefined main.c list.c money.c -o bill
```

- `-g` keeps names and line numbers in the program.
- `-O0` means no speed tricks, so every variable stays visible.
- `-fsanitize=address,undefined` stops the program at the exact line of a memory error or a forbidden number.

For a project with a Makefile or CMake, the tool adds these flags in a **separate build folder**. It never touches the normal build.

### 5.2 Catch the failure

Run the checked program once inside gdb (the standard debugger on Linux). When it stops, take the first function that belongs to the user's own code. Save for every function in the chain: file, line, text of the line, and the values on that line.

### 5.3 Walk back: where was the bad value born?

This is the heart of the tool. We do not record. We **run the program again** and let the processor watch one place in memory. This is called a *hardware watchpoint*: the processor itself stops when that place changes, so the program stays fast.

**Step 1. Choose the suspect on the failing line.**

| Error | Suspect |
|---|---|
| Division by zero | the name after `/` or `%` |
| Empty pointer | the names whose value is 0 |
| Outside an array, or a crash without an empty pointer | the names inside `[ ]`, else the pointers |
| Number too big | all numbers on the line |
| Used after it was given back | the pointer, and the place where `free` was called (the checker reports it) |

Never take the name on the left side of `=`. It is not set yet. Never take function names.

**Step 2. Did it come from the caller?** If the suspect is a parameter that this function never changes, go up to the line that called the function and take the argument at the same position. This needs no new run.

**Step 3. Else: find the last change.** Run again. When this function call begins, watch the place of the value. Remember the last change before the failure. That is the line.

- For a local variable, first write a strange number into it. Otherwise `int x = 0;` is not seen, because the memory often already holds 0 and the processor reports only real changes.
- For something like `c->argv[2]`, first watch only inside this function call. If nothing changed there, watch from the start of the program.

**Step 4. Read the line of the change and go on.**

| The line looks like | What to do |
|---|---|
| `x = find(...)` | The value came out of `find`. Look which `return` line ran last in `find`. Go on there. |
| `free(x)` | "The memory was given back here." Stop. |
| `x = a + b` | Follow the name with the same bad value, else the first name. |
| `p = malloc(n)` and the error was "outside the memory" | Follow the size `n`. |
| any line | Also show the `if`, `while` or `for` that let this line run. Often that is the wrong line. |
| a line that does not name the value at all | Strong sign of a memory overflow. Show it in red. |

**Step 5. Stop** when no name is left, or after 9 steps. If the end is not clear, write "I lost the trail here. Click a value to go on."

**Special case:** if the chain is more than 300 calls deep, the bug is "this function calls itself again and again". Show the first call and its values.

**Which moment?** A place in time is written like this: "the 3rd time that line `object.c:709` ran, after the 1st call of `setCommand` began". By counting we can come back to the same moment in every run. The program must do the same thing each time (see 5.8).

### 5.4 The tree of function calls

Build the program one more time with the gcc flag `-finstrument-functions`. Then every function calls our small recorder when it begins and ends. The recorder writes only 8 bytes for each event: the address of the function, and one bit for "begin" or "end". Names and lines are looked up later.

If the program crashes, the functions that are still open are the red path.

**Fold the tree, or nobody can read it:**

- the same call many times: `item_new x3`
- the same pair again and again: `[item_new, list_add] x3`
- code that is not yours (`/usr`, `node_modules`, `deps`): closed
- tiny helper functions that are called everywhere: closed

In an earlier test, one Redis command made 336 calls. After folding and following the value, 21 stops in 6 files were left.

### 5.5 Look inside one function

When the user clicks a function, run again, go to that call, and record every line **only inside it**, with all values. Use the normal debug build for this (`-g -O0` without the checks), because it is about five times faster. For small programs (under about 20,000 steps), record everything at once. Then every click is instant.

### 5.6 Compare a good and a bad input

1. Run both. Write down the function calls.
2. Find the first place where the two lists differ. Mark it orange.
3. If the lists are the same, record the lines and values of both. Find the first value that differs and has no reason in the input.

Nice extra for later (idea, not tested): the tool makes the good input itself. It takes the failing input and removes or changes small parts until it works.

### 5.7 Give it to an AI

The bug card and the path are a text of about 20 lines. That is much less than the source files. In my Redis example, the path was about 175 tokens and the 6 files were about 180,000 tokens. (A token is a small piece of text that an AI reads.)

- Button **Copy card**: copies the text, so you can paste it anywhere.
- Later an **MCP server**. MCP is a standard way to give an AI new tools. Tools: `run_input`, `get_bug_card`, `get_path`, `look_inside`, `who_set`, `compare_runs`.

### 5.8 When the program is not the same each time

Running again only works if the program does the same thing again. Time, random numbers, threads and network can break this.

| Problem | Answer |
|---|---|
| Memory addresses change | gdb switches this off by itself. Also look up addresses again in each run, never save them. |
| Random numbers | Let the user set a fixed start number (seed). |
| Server programs | Start the server again for each run and send the same request. This worked with Redis. |
| Threads | First version: only the main thread. |
| Everything else | Use `rr` on Linux. It records once and plays back exactly the same. I did not test this. |

The tool must check this: after each new run, the program must stop at the same line. If not, tell the user.

---

## 6. File formats

### `journey.json`: how to build and run this project

The extension guesses this file from the Makefile, CMakeLists.txt or the open file. The user can correct it.

```json
{
  "name": "bill",
  "language": "c",
  "build": "gcc {flags} main.c list.c money.c -o {out}",
  "run": "{out} {input}",
  "send": null,
  "own": ["*.c", "*.h"],
  "skip": ["deps/**"],
  "stop_after_seconds": 10
}
```

`{flags}` and `{out}` are filled in by the tool. `send` is a script for servers: it sends the failing request.

### `card.json`: the bug card

```json
{
  "version": 1,
  "status": "crash",
  "input": "butter",
  "stopped": { "file": "list.c", "line": 20, "text": "prev->next = p->next;", "why": "empty pointer" },
  "bad": [ { "name": "prev", "value": "0x0" } ],
  "back": [ { "file": "list.c", "line": 17, "text": "Item *prev = NULL;", "why": "prev became 0x0", "kind": "born" } ],
  "path": [ { "fn": "main", "file": "main.c", "line": 12 }, { "fn": "remove_item", "file": "list.c", "line": 20 } ],
  "trail": "complete",
  "runs": 3,
  "seconds": 0.8
}
```

`status` is one of: `crash`, `wrong_output`, `never_ends`, `ok`. `trail` is `complete` or `lost`. `kind` is one of: `given`, `changed`, `returned`, `freed`, `control`, `born`.

### `run.journey`: one recorded run

JSON Lines, which means one small JSON object on each line. So the viewer can start before the file is complete.

```json
{"t":"start","version":1,"language":"c","program":"bill","input":"butter"}
{"t":"file","id":1,"path":"list.c","hash":"a41f..."}
{"t":"call","id":7,"parent":1,"fn":"remove_item","file":1,"line":16}
{"t":"line","n":58,"call":7,"file":1,"line":18,"set":{"prev":"0x0"}}
{"t":"object","n":59,"at":"0x5555555592a0","type":"Item","value":{"name":"butter","price":"90","qty":"3","next":"0x555555559270"}}
{"t":"return","n":60,"call":6,"value":"324"}
{"t":"print","n":61,"text":"total 324"}
{"t":"fail","n":66,"call":7,"file":1,"line":20,"why":"empty pointer"}
{"t":"end","code":139,"steps":66}
```

Write only what **changed** in each step. In my test, 87 steps needed 14 KB.

Save the hash of each source file. If the user changes the code later, show "this run is from older code".

---

## 7. Parts and folders

```text
code-journey/
  PLAN.md  CLAUDE.md  README.md  LICENSE
  engine/
    gdb/cj.py            catch + walk back + look inside (runs inside gdb)
    gdb/steps.py         step recorder
    calls/hook.c         function call recorder
    python/recorder.py   Phase 4
    cli/                 the command "cj" for the terminal
  format/                JSON schemas + example files
  viewer/                the screen: one web page, no server
  extension/             the VS Code extension
  tests/bugs/c/          small programs with one planted bug each
  tests/bugs/python/
  tests/big/             script that downloads Redis and cJSON and plants bugs
```

**Tools:** Python 3 inside gdb for the engine. TypeScript for the viewer and the extension. No big framework in the viewer: simple HTML and SVG, and draw only what is visible, so that 10,000 calls do not make it slow.

**Computer:** Linux first, and Windows through WSL (Linux inside Windows). Check with `gdb --version` and `gcc --version`. My tests used gdb 15.1 and gcc 13.3. Mac comes later, because Macs use lldb instead of gdb.

**Licence:** MIT is a good choice, because then everybody may use it.

### Terminal commands

```bash
cj card  ./bill butter                 # print the bug card
cj card  ./bill --expect "324"         # wrong output: give the right output
cj tree  ./bill butter                 # print the path
cj look  ./bill butter --call 7        # all lines and values of one call
cj compare ./bill --good bread --bad butter
cj open  ./bill butter                 # open the screen in the browser
```

### VS Code extension

- Command **Code Journey: Run with input** and a small play button above `main`.
- The screen opens in a *webview* (a web page inside VS Code) beside the code.
- A click on a step also opens the real file at that line.
- The failing line gets a red mark in the normal editor. The birth line gets an orange mark.
- It only starts programs in folders that the user trusts (VS Code calls this "Workspace Trust").
- The extension only starts the `cj` command and shows the result. All real work is in the engine. So the same engine works in the terminal, in tests, and for AI.

---

## 8. Traps I already fell into

These cost me time. Claude Code: put a test for each one.

| Trap | Answer |
|---|---|
| gdb stops one step **after** the change, so the line is wrong. | Take the line of the address just before: `gdb.find_pc_line(pc - 1)`. |
| `int x = 0;` is not seen as a change. | First write a strange number into the local variable. Do it again in every run that counts changes. |
| A line like `if (a) x++;` was reached, but `x++` did not run. | Do not count such a line as "x was set here". Only trust the watchpoint. |
| A breakpoint on a `return g(x)` line stops **before** `g` runs. | To look inside `g`, use the later moment (when the value arrived), not this one. |
| An error inside a gdb `stop()` function is almost invisible. gdb simply stops there. | Catch every error inside `stop()` and write it to a log. |
| `lookup_global_symbol` gave me the wrong file. | Stop in the function first, then ask the frame for its file. |
| Lines from inside `printf` looked like own code, because the path was not complete. | A file is "own" only if the path is complete, the file exists, and it is inside the project. |
| Memory addresses of a server were different in each run. | Look up the address again in every run, from the name. |
| Variables show old random values before they are set. | Mark them "not set yet" until a line sets them. |
| A variable from an inner `{ }` block is gone after the block ends. | Ask for it with the block of the changed line. |
| The memory checker complains inside gdb. | Set `ASAN_OPTIONS=detect_leaks=0:abort_on_error=1:detect_stack_use_after_return=0`, and the same for `UBSAN_OPTIONS`. |
| Python: `PY_UNWIND` events may not be switched off by returning `DISABLE`. | Use a separate callback that returns nothing. |
| DAP: asking for a bad pointer gives an answer without a body. | Show "points nowhere". That is useful information. |
| Quotes in program arguments. | Test with spaces, `#`, quotes and brackets in the input. |

---

## 9. Phases

Do them in this order. After Phase 3 there is something real to publish, even if it is only for C.

### Phase 0. Tests first

**Do:** make the folders, the file formats, and the 20 small C programs from the list in part 10. For each program write a small file with: input, right output (if needed), and the line numbers that count as "the real cause". Save Appendix A as `prototype/cj.py` and make one command that runs all tests.
**Done when:** `make test` prints a table with all 20 programs, and the prototype finds at least 18.
**Not now:** no screen, no extension.

### Phase 1. The bug card in the terminal

**Do:** write the engine again as clean code with small functions. Use Appendix A only as a guide. Add `card.json`, the checked build, `journey.json`, "wrong output", "never ends", and the message "I lost the trail here".
**Done when:**
- `cj card ./bill butter` prints the card from part 4
- at least 18 of 20 small programs give the exact line
- the Redis test gives the exact line in under 5 seconds
- for Lua the tool says "I lost the trail here" and does not show a wrong birth line as sure

### Phase 2. The screen

**Do:** the function call recorder, the folding, the step recorder (Appendix B), and the viewer as one HTML page that reads `card.json` and `run.journey`.
**Done when:** `cj open ./bill butter` shows the bug card, the tree, the code and the list as boxes and arrows. Arrow keys work. A test file with 10,000 calls opens in under 2 seconds.

### Phase 3. The VS Code extension

**Do:** put the viewer into a webview, add the commands and the marks in the editor.
**Done when:** a new user installs the extension file, opens a C folder, clicks play, types an input and sees the card. Test it in a clean VS Code with no other extensions.
**Then publish version 0.1.** Do not wait for more languages.

### Phase 4. Python

**Do:** a recorder with `sys.monitoring` (Python 3.12 or newer, much faster than a debugger), and the same walk back on the recorded steps. In my test this worked for all 8 small Python bugs after two rule fixes.
**Done when:** at least 7 of 8 Python programs give the exact line.

### Phase 5. Big projects

**Do:** servers (`send` script), many files, start and stop recording at the right moment, keep only the last events ("flight recorder"), look inside one call by running again.
**Done when:** it works on Redis and on one project that you have never seen before. Write down honestly what fails.

### Phase 6. Compare and AI

**Do:** the Compare button, the text export and the MCP server. Read the current MCP documentation first.
**Done when:** Claude Code can fix 5 of the planted bugs when it gets only the tools of our server and the project folder.

### Phase 7. More languages

**Do:** one language at a time. C++ first (same engine, but test templates and classes). Then JavaScript and Java. DAP works for many languages, but it is slow, so use it only to look inside one function.

### Phase 8. Release

**Do:** check that the name "Code Journey" is still free. README with one short moving picture (15 seconds: input, red place, birth line), install steps, "what it cannot do", 5 examples. Publish in the VS Code Marketplace and on Open VSX. Then show it on Hacker News and in the C and Python groups on Reddit.

---

## 10. The planted bugs

Claude Code: write these programs again. Keep each one under 30 lines. Write the "real cause" line down **before** you run the tool.

| Program | The bug | The real cause |
|---|---|---|
| null_first | removes the first item of a list, `prev` is still NULL | the line that sets `prev = NULL` |
| loop_one_more | loop uses `<=` instead of `<` | the `for` line |
| use_after_free | item is given back, then its price is read | the `free` line |
| divide_zero | average of paid bills, but no bill is paid | the counter that stays 0 |
| minus_one_index | search gives -1, used as index | the `return -1` line |
| name_too_long | a long name overwrites the price beside it | the `strcpy` line |
| number_too_big | 70000 x 70000 does not fit in an int | the multiply line |
| never_ends | a function calls itself and never stops | the stop condition |
| wrong_plus | tax is subtracted, not added | the `return` line |
| file_missing | the file does not exist, nobody checks | the `fopen` line |
| forgot_next | new list item, `next` is not set | the `malloc` line of that item |
| double_free | the name is given back two times | the first `free` line |
| missing_break | `switch` without `break` | the line of the next case that changed the price |
| int_division | 5 / 2 gives 2, not 2.5 | the line with `/` |
| wrong_name | `m[row][row]` instead of `m[row][col]` | that line |
| no_end_mark | text copied without the end mark | the `malloc` or the loop line |
| old_pointer | old pointer used after `realloc` | the `realloc` line |
| swapped_args | x and y given in the wrong order | the calling line |
| gone_buffer | gives back a local array | the `return` line |
| minus_hash | the hash becomes negative, used as index | the hash line |

Add new bugs all the time. When a friend shows you a real bug, make a small copy of it for this folder.

### Bugs in real programs

| Program | Change this | Failing input |
|---|---|---|
| Redis 7.2.5 | `src/object.c`, function `tryObjectEncodingEx`: after `if (o->refcount > 1) return o;` add `if (sdslen(s) == 13) return NULL;`. Build with `make OPT=-O0 MALLOC=libc`. | `SET city "pune maharash"` (13 letters). It works with 12 letters. |
| cJSON | `get_array_item`: change `(index > 0)` to `(index + 1 > 0)` | read every item of an array |
| cJSON | `cJSON_strdup`: remove `+ sizeof("")` | make a string and print it |
| Lua 5.4.7 | `lstrlib.c`, `str_rep`: change `(size_t)n * l` to `(size_t)(n - 1) * l` in the line of `totallen` | `print(#string.rep("abcdefghij",500))` |
| Lua 5.4.7 | `ltablib.c`, `tconcat`: change `i < last` to `i <= last` in the `for` line | `print(table.concat({"a","b","c"},","))` prints `a,b,c,` |
| Lua 5.4.7 | `ltable.c`, `luaH_getint`: change the first `< alimit` to `<= alimit` | read an array one step too far |

**Rule against cheating yourself:** keep 5 bugs in a separate folder `tests/bugs/never_seen/`. Do not look at them while you change rules. Their score is the honest score.

---

## 11. Is it really faster?

"Very fast" must be measured, not only said.

1. Take 10 bugs that your friends have not seen.
2. Each friend finds 5 with the normal VS Code debugger and 5 with our tool. Mix which ones.
3. Stop the time until they show the right line.

**Goal:** with our tool, the right line in under 30 seconds for at least 8 of 10 bugs, and clearly faster than the normal debugger.

If this fails after Phase 2, stop and think again before you build the extension. Another good choice is then to help CodeTracer or debug-graph instead.

---

## 12. Safety and private data

- The tool starts real programs. Only do this in trusted folders, and only when the user clicks.
- A recording can hold passwords and customer data. Hide values of names like `password`, `token`, `secret`, `key`.
- Everything stays on the computer. No upload. Put `.journey/` into `.gitignore`.
- Values come from the program and can hold HTML. Always show them as plain text. Use a strict content policy in the webview.

---

## 13. Not now

- a separate desktop app
- threads, except the main one
- changing values while the program runs
- a cloud service or accounts
- drawing the whole project as one giant graph (nobody can read it)

---

## 14. Words

| Word | Meaning |
|---|---|
| Codebase | all code files of one project |
| Input | what you give to the program, for example a name or a file |
| Breakpoint | a mark that says "stop here" |
| Debugger | a program that can stop another program and look inside. For C on Linux: gdb |
| Pointer | a variable that holds the address of another thing. Like a paper with a house number on it |
| NULL | an empty pointer. The paper has no house number |
| Struct | one box with several values, for example name, price and quantity |
| Function call | when one part of the code starts another part |
| Frame | the place where one function call keeps its variables |
| Stack | all open function calls, one on top of the other |
| Watchpoint | "tell me when this place in memory changes" |
| Macro | a short word that is replaced by longer code before the program is built |
| Sanitizer | extra checks that stop the program at the exact line of a memory error |
| DAP | Debug Adapter Protocol, the language VS Code uses to talk to debuggers |
| Webview | a web page inside VS Code |
| JSON | a simple text format for data |
| MCP | a standard way to give tools to an AI |
| Extension | a small add-on for VS Code |

---

## 15. Sources

- CLAUDE.md size and rules: https://code.claude.com/docs/en/memory
- CodeTracer: https://github.com/metacraft-labs/codetracer and its VS Code extension: https://github.com/metacraft-labs/codetracer-vscode-extension
- debug-graph: https://github.com/K0IN/debug-graph
- Undo in VS Code: https://undo.io/resources/time-travel-debug-vscode-extension/
- Debug Visualizer: https://github.com/hediet/vscode-debug-visualizer
- rr: https://github.com/rr-debugger/rr
- Star numbers were read from GitHub on 22 December 2026. Test numbers are my own.

---

## Appendix A. The test engine (for Claude Code)

You can skip this part if you are not Claude Code. This is the real code that made the results in part 3. It is test code: short and dense. Do not copy its style. Save it as `prototype/cj.py`.

How to run it:

```bash
gcc -g -O0 -fno-omit-frame-pointer -fsanitize=address,undefined -fno-sanitize-recover=undefined bug.c -o bug
CJ_ROOT=$PWD gdb -q -batch -x cj.py --args ./bug input 2>&1 | grep CARD
CJ_ROOT=$PWD CJ_EXPECT="30" gdb -q -batch -x cj.py --args ./bug input 2>&1 | grep CARD     # wrong output
CJ_ROOT=$PWD/src CJ_SEND=$PWD/send_bad.py gdb -q -batch -x cj.py --args ./src/redis-server --port 7051 --save "" --appendonly no 2>&1 | grep CARD     # server
```

`send_bad.py` waits until the server is ready and then sends the failing request:

```text
import socket, time
for _ in range(100):
    try: s = socket.create_connection(("127.0.0.1", 7051), timeout=30); break
    except OSError: time.sleep(0.05)
s.sendall(b"*3\r\n$3\r\nSET\r\n$4\r\ncity\r\n$13\r\npune maharash\r\n")
try: s.recv(200)
except OSError: pass
```

```python
# cj.py = small test engine of "Code Journey" (22 Dec 2026, tested with gdb 15.1, gcc 13.3, Linux x86-64). It runs inside gdb:
#     gdb -q -batch -x cj.py --args ./program input
# It prints the bug card: where the program stopped, the path, the bad value, and where the bad value was born.
# It records nothing. It runs the program again and lets the processor watch ONE place in memory (hardware watchpoint).
# Settings (environment): CJ_ROOT = folder with your own code, CJ_SEND = script that sends the failing input (for servers),
#     CJ_EXPECT = the right output (only needed when the program does not crash but prints something wrong)
import gdb, os, re, subprocess
ROOT = os.path.realpath(os.environ.get("CJ_ROOT", ".")); SEND = os.environ.get("CJ_SEND"); EXPECT = os.environ.get("CJ_EXPECT"); ERR, OUT = "/tmp/cj.err", "/tmp/cj.out"
NAME = r"[A-Za-z_]\w*"; PATHNAME = NAME + r"(?:(?:->|\.)" + NAME + r"|\[\w+\])*"
NOT_NAMES = set("if for while return else int char long void struct sizeof const unsigned NULL free printf".split())
runs = 0; signal = None; sources = {}; WHY = ""
for c in ("set python print-stack full", "set pagination off", "set confirm off", "set breakpoint pending on", "set print elements 40", "handle SIGPIPE nostop noprint pass"): gdb.execute(c, to_string=True)
os.environ["ASAN_OPTIONS"] = "detect_leaks=0:abort_on_error=1:detect_stack_use_after_return=0"; [gdb.execute(f"set environment {x}_OPTIONS " + os.environ["ASAN_OPTIONS"]) for x in ("ASAN", "UBSAN")]
gdb.execute("set args " + gdb.parameter("args") + " >" + OUT + " 2>" + ERR)
def on_stop(e):
    global signal; signal = getattr(e, "stop_signal", None)
gdb.events.stop.connect(on_stop); gdb.events.exited.connect(lambda e: on_stop(None))

# ---------- small helpers ----------
def alive():
    try: gdb.newest_frame(); return True
    except gdb.error: return False
def run():
    global runs, signal; runs += 1; signal = None
    if SEND: subprocess.Popen(["python3", "-I", SEND])
    gdb.execute("run", to_string=True)
def clear():
    if alive(): gdb.execute("kill", to_string=True)
    for b in gdb.breakpoints() or (): b.delete()
def own(fr):                                    # is this frame in the user's own code?
    st = fr.find_sal().symtab; p = st.fullname() if st else ""
    return os.path.isabs(p) and os.path.exists(p) and os.path.realpath(p).startswith(ROOT)
def text(path, line):
    if path not in sources: sources[path] = open(path, errors="replace").read().split("\n")
    return sources[path][line - 1].strip()
def value(fr, e, block=None):                   # (value, address, size) of an expression in a frame
    try:
        fr.select()
        try: v = gdb.parse_and_eval(e)
        except gdb.error:                       # a variable of an inner { } block that has just ended
            if not block: return None
            v = gdb.lookup_symbol(e, block)[0].value(fr)
        return v.format_string(max_elements=16), (int(v.address) if v.address is not None else None), v.type.sizeof
    except (gdb.error, AttributeError, TypeError): return None
def describe(fr, change=False):                 # everything we want to remember about one frame
    sal = fr.find_sal()
    if change and gdb.find_pc_line(fr.pc() - 1).symtab: sal = gdb.find_pc_line(fr.pc() - 1)      # a watchpoint stops just AFTER the change
    p = sal.symtab.fullname(); t = text(p, sal.line); inside = [n for x in re.findall(r"\[([^\]]+)\]", t) for n in re.findall(NAME, x)]
    names = [n for n in dict.fromkeys(re.findall(PATHNAME, t) + inside) if re.split(r"->|\.|\[", n)[0] not in NOT_NAMES]; names += [re.split(r"->|\.|\[", n)[0] for n in names]
    vals = {n: v for n in dict.fromkeys(names) if (v := value(fr, n, gdb.block_for_pc(fr.pc() - 1) if change else None))}; b = fr.block(); st = []; g = fr
    while b.function is None: b = b.superblock
    while g: st.append((g.name(), int(g.read_register("rbp")), own(g))); g = g.older()
    return dict(fn=fr.name(), file=sal.symtab.filename.split("/")[-1], path=p, line=sal.line, text=t, vals=vals, params=[y.name for y in b if y.is_argument], stack=st)
def snapshot(change=False):                     # the inner frame of the user's own code
    fr = gdb.newest_frame(); inner = own(fr)
    while fr and not own(fr): fr = fr.older()
    return describe(fr, change and inner) if fr else None
def place(key):                                 # "&c->argv[2]" -> the memory address of c->argv[2], now, in this run
    v = gdb.parse_and_eval(key[1:]); return cell(int(v.address), v.type.sizeof)
cell = lambda adr, size: f"*(unsigned {({1: 'char', 2: 'short', 4: 'int', 8: 'long'}).get(size, 'long')} *){adr:#x}"
clock = 0                                       # counts all probe hits of one run, so we know which one was the last
class Probe(gdb.Breakpoint):                    # does not stop the program: it only remembers the last time it was hit
    def __init__(s, key, watch=False, stop_at=0): s.key = key; spec = place(key) if key.startswith("&") else key; super().__init__(spec, gdb.BP_WATCHPOINT if watch else gdb.BP_BREAKPOINT); s.silent = True; s.n = 0; s.last = None; s.watch = watch; s.stop_at = stop_at
    def stop(s):
        s.n += 1
        if s.stop_at: return s.n >= s.stop_at
        global clock; clock += 1; s.last = (s.n, snapshot(s.watch), clock, (s.key, s.watch)); return False

# ---------- going back in time = running again ----------
# A place in time is written as (since, spec, is_watch, count, fresh): "after the function call `since` began, the count-th time that spec was hit".
# since = (function, which call of it, counted from the start of the program). end = None means: the failure.
# The 5th part is "fresh": the place of a local variable that is not set yet. We put a strange number in it first,
# so that even "= 0" is seen as a change (the processor only reports a write when the value becomes different).
def poison(place): gdb.execute(f"set var {place} = 0x5a5a5a5a5a5a5a5a", to_string=True)
def replay(arm, end):                           # run again, call arm[since]() when that call begins, stop at the end
    clear(); m = gdb.Breakpoint("main"); m.silent = True; run(); m.delete(); arm = dict(arm); last = [None]
    if end:
        old = arm.get(end[0], lambda: None)
        def both():
            old()
            if end[4]: poison(end[4])
            last[0] = Probe(end[1], end[2], end[3])
        arm[end[0]] = both
    gates = {}
    for w in arm:
        if w[0] == "main": arm[w]()
        else: g = gdb.Breakpoint(w[0]); g.silent = True; g.ignore_count = w[1] - 1; gates[w] = g
    while alive():
        gdb.execute("continue", to_string=True); new = [w for w in gates if gates[w].is_valid() and gates[w].hit_count >= w[1]]
        for w in new: gates.pop(w).delete(); arm[w]()
        if not new or signal or (last[0] and last[0].n >= last[0].stop_at): break
def go(since, probes, end, fresh=None):
    """Run again and give back the LAST probe that was hit before the end. probes = [(spec, is_watch)]."""
    ps = []
    def arm():
        if fresh: poison(fresh)
        for p in probes:
            try: ps.append(Probe(*p))
            except gdb.error: pass              # this expression has no place in memory yet
    try: replay({since: arm}, end)
    except gdb.error: return None               # for example: the processor cannot watch this address
    hits = [p.last for p in ps if p.last and p.last[1]]; return max(hits, key=lambda h: h[2]) if hits else None
def calls_until(names, end):                    # how many times was each function called before this moment?
    bs = {}
    def arm():
        for n in dict.fromkeys(names):
            if n != "main": bs[n] = gdb.Breakpoint(n); bs[n].silent = True; bs[n].ignore_count = 10**9
    replay({("main", 1): arm}, end); return {"main": 1, **{n: b.hit_count for n, b in bs.items()}}

# ---------- the walk back ----------
def owner(snap, address):                       # which call does this stack address belong to? None = heap or global
    if not 0x7ffffff00000 <= address <= 0x7ffffffff000: return None
    for k, (fn, rbp, mine) in enumerate(snap["stack"]):
        if rbp >= address: return k
def split_args(s):
    out = []; d = 0; cur = ""
    for ch in s:
        d += ch in "([{"; d -= ch in ")]}"
        if d < 0: break
        if ch == "," and d == 0: out.append(cur.strip()); cur = ""
        else: cur += ch
    return out + [cur.strip()]
chain = []; seen = set()
def note(s, why, control=True):
    if (s["file"], s["line"], why) in chain_keys: return
    chain_keys.add((s["file"], s["line"], why)); chain.append((s["file"], s["line"], why, s["text"])); c = control and control_line(s["path"], s["line"])
    if c: chain.append((s["file"], c, "   this line decided that the line above runs", text(s["path"], c)))
chain_keys = set()
def control_line(path, line):                   # the nearest if / while / for above that has a smaller indent
    text(path, line); src = sources[path]; ind = lambda l: len(l) - len(l.lstrip()); me = ind(src[line - 1])
    for k in range(line - 1, max(0, line - 60), -1):
        l = src[k - 1]
        if l.strip() and ind(l) < me and not re.match(r"\s*[{}#]", l):
            if re.match(r"\s*(?:\}\s*)?(?:else\s+)?(?:if|while|for|switch|case|else)\b", l): return k
            if ind(l) == 0: return None
            me = ind(l)
def back(name, snap, end, deep=0):
    """Where was the value of `name` (seen in snap) born?  end = the moment when snap was taken."""
    if deep > 9 or name not in snap["vals"] or (snap["file"], snap["line"], name, snap["fn"]) in seen: return
    seen.add((snap["file"], snap["line"], name, snap["fn"])); val, adr, size = snap["vals"][name]; base = re.split(r"->|\.|\[", name)[0]; plain = base == name
    if adr is None: return
    if plain and "up" in snap and name in snap["params"] and not lines_with(snap["fn"], sets(name)):      # fast way: a parameter that is never changed here
        here = snap["up"]; m = re.search(re.escape(snap["fn"]) + r"\s*\(", here["text"]) if here else None
        if m: return given(name, val, snap["fn"], snap["params"], here, m, end, deep)
    k = owner(snap, adr); mine = next(i for i, q in enumerate(snap["stack"]) if q[2]); n = calls_until([f for f, _, o in snap["stack"] if o], end)
    call = lambda i: (snap["stack"][i][0], n.get(snap["stack"][i][0], 1) - sum(1 for q in snap["stack"][:i] if q[0] == snap["stack"][i][0]))
    local = k is not None and plain and name not in snap["params"] and k == mine; tries = []
    if not plain: tries.append((call(mine), [("&" + name, True)], None))                                  # look inside this call first
    tries.append((("main", 1) if k is None else call(k), [(cell(adr, size), True)] + ([(l, False) for l in lines_with(snap["fn"], r"^(?!.*(?:\b(?:if|for|while|case)\b|\?|&&|\|\|)).*" + sets(name))] if plain and k == mine else []), cell(adr, size) if local else None))
    for since, probes, fresh in tries:
        last = go(since, probes, end, fresh)
        if last:                                # the value was set after the call began: this is the line
            cnt, s, _, probe = last; free = re.match(r"\s*(free|realloc)\s*\(", s["text"]); named = re.search(r"\b" + re.escape(base) + r"\b", s["text"]) or s["fn"] != snap["fn"]
            note(s, f"the memory of {name} was given back here" if free else f"{name} became {val[:40]}" + ("" if named else "   <-- this line does not even name " + name))
            if not free: follow(s, name, (since, probe[0], probe[1], cnt, fresh), deep, val)
            return
    if k is not None:                           # it was already there when the call began: it came from the caller
        since = call(k); here = at_call(since)
        if not here: chain.append(("-", 0, f"{name} = {val[:40]} came from outside (the input)", "")); return
        m = re.search(re.escape(since[0]) + r"\s*\(", here["text"])
        if m and name in here["callee_params"]: given(name, val, since[0], here["callee_params"], here, m, end_at_call(since), deep)
sets = lambda name: r"(?:(?<![\w.>])" + re.escape(name) + r"\s*(?:[-+*/%&|^]|<<|>>)?=(?!=)|(?:\+\+|--)" + re.escape(name) + r"\b|(?<![\w.>])" + re.escape(name) + r"(?:\+\+|--))"
def given(name, val, fn, params, here, m, end, deep):       # the caller gave the value: go on with the caller's own expression
    note(here, f"{name} = {val[:40]} was given to {fn}()"); arg = split_args(here["text"][m.end():])[params.index(name)]
    for a in [arg] + re.findall(PATHNAME, arg):
        if a in here["vals"]: return back(a, here, end, deep + 1)
def at_call(since):                             # stop when this call begins and look at the caller
    clear(); b = gdb.Breakpoint(since[0]); b.silent = True; b.ignore_count = since[1] - 1; run(); fr = gdb.newest_frame(); blk = fr.block(); up = fr.older()
    while blk.function is None: blk = blk.superblock
    if not up or not own(up): return None
    return dict(describe(up), callee_params=[y.name for y in blk if y.is_argument])
def end_at_call(since): return (("main", 1), since[0], False, since[1], None)          # the moment when this call began
def follow(s, name, end, deep, bad=None, later=None):      # the line is known: where did ITS value come from?
    # end = the moment just before this line ran (or just after, for a watchpoint). later = a moment when this line has surely finished.
    t = s["text"]; rhs = re.split(r"\breturn\b", t, maxsplit=1)[-1] if re.search(r"\breturn\b", t) else re.split(r"(?<![=<>!+\-*/])=(?!=)", t, maxsplit=1)[-1]
    bad = bad or s["vals"].get(name, ("",))[0]; names = [n for n in dict.fromkeys(re.findall(PATHNAME, rhs)) if n != name and n in s["vals"]]; same = [n for n in names if s["vals"][n][0] == bad]
    starts = re.match(r"\s*(?:\([^()]*\)\s*)?(" + NAME + r")\s*\(", rhs); calls = [c for c in re.findall(r"(" + NAME + r")\s*\(", rhs) if c not in NOT_NAMES]
    for c in ([starts[1]] if starts and starts[1] in calls else [] if names else calls):        # the value came back from a function
        lines = return_lines(c)
        if not lines: continue
        e = later or end; x = go(e[0], [(l, False) for l in lines], e)
        if x: note(x[1], f"{c}() gave this back"); follow(x[1], "", (e[0], x[3][0], x[3][1], x[0], None), deep + 1, bad, e); return
    size = [n for n in names if re.search(r"overflow|bounds", WHY) and re.search(r"alloc\w*\s*\(|buffinitsize", rhs) and s["vals"][n][2] <= 8 and not s["vals"][n][0].startswith(("0x", "{"))]      # too small memory: follow the size
    if names and deep < 5: back((size or same or names)[0], s, end, deep + 1)
def lines_with(fn, pattern):                    # file:line of every line of this function that fits the pattern
    try: sal = gdb.decode_line(fn)[1][0]
    except (gdb.error, TypeError): return []
    p = sal.symtab.fullname() if sal.symtab else ""
    if not (os.path.isabs(p) and os.path.exists(p) and os.path.realpath(p).startswith(ROOT)): return []
    b = gdb.block_for_pc(sal.pc)
    while b.function is None: b = b.superblock
    ls = sorted({e.line for e in sal.symtab.linetable() if b.start <= e.pc < b.end and e.line > 0}); return [f"{sal.symtab.filename.split('/')[-1]}:{l}" for l in ls if re.search(pattern, text(p, l))]
return_lines = lambda fn: lines_with(fn, r"\breturn\b")

# ---------- the bug card ----------
def suspects(s, why):                           # which names on the stopped line should we follow first?
    t = s["text"]; left = re.match(r"(?:[\w*]+\s+\**)?(" + PATHNAME + r")\s*=(?!=)", t); v = {n: x for n, x in s["vals"].items() if not x[0].startswith("{") and not (left and n == left[1])}      # the left side is not set yet
    null = [n for n in v if v[n][0] == "0x0"]; index = [n for x in re.findall(r"\[([^\]]+)\]", t) for n in re.findall(NAME, x) if n in v]; pointer = [n for n in v if v[n][0].startswith("0x")]
    if "division" in why or signal == "SIGFPE": r = [n for n in re.findall(r"[/%]\s*(" + PATHNAME + ")", t) if n in v]
    elif "null" in why or null: r = null
    elif "overflow" in why and "integer" in why: r = []
    elif re.search("overflow|index|out of bounds|free|address", why) or signal in ("SIGSEGV", "SIGBUS"): r = index or pointer
    else: r = []
    return (r or list(v))[:2]
clear(); m = gdb.Breakpoint("main"); m.silent = True; run(); m.delete(); gdb.execute("continue", to_string=True)
if not alive():                                 # no crash. Is the output wrong?
    got = open(OUT, errors="replace").read().strip()
    if not EXPECT or got == EXPECT: print("CARD the program finished without an error, output: " + got[:80]); gdb.execute("quit")
    prints = [("printf", False), ("puts", False), ("putchar", False), ("__printf_chk", False)]; start = ("main", 1); n, s, _, (fn, _) = go(start, prints, None); end = (start, fn, False, n, None); print(f"CARD WRONG OUTPUT  got {got[:60]}, expected {EXPECT}\nCARD PRINTED AT    {s['file']}:{s['line']}   {s['text']}")
    hit = [x for x in s["vals"] if s["vals"][x][0] == got]
    if hit: back(hit[0], s, end)
    else: follow(dict(s, text="return " + s["text"].split(",", 1)[-1]), "?", end, 0)
    for f, l, w, t in chain: print(f"CARD   back    {f}:{l}   {w}   |  {t[:110]}")
    print(f"CARD runs of the program: {runs}"); clear(); gdb.execute("quit")
e = open(ERR, errors="replace").read(); why = "".join(re.findall(r"runtime error: (.*)|ERROR: AddressSanitizer: (.*?) on", e)[0]) if "runtime error" in e or "ERROR: Add" in e else ""
s = snapshot(); stop_signal = signal; WHY = why
if len(s["stack"]) < 300:                       # describe all callers now, this saves many runs
    fr = gdb.newest_frame(); a = s
    while not own(fr): fr = fr.older()
    while a: fr = fr.older(); a["up"] = describe(fr) if fr and own(fr) else None; a = a["up"]
print(f"CARD STOPPED   {s['file']}:{s['line']}   {s['text']}\nCARD WHY       {why or stop_signal}")
mine = [q[0] for q in s["stack"] if q[2]]; print("CARD PATH      " + " > ".join(reversed(mine[:14])) + (f" ... ({len(mine)} calls deep)" if len(mine) > 14 else ""))
if len(mine) > 300: print(f"CARD CAUSE     {mine[0]}() calls itself again and again (more than {len(mine) - 1} times)")
else:
    sus = suspects(s, why); print("CARD BAD VALUE " + ", ".join(f"{n} = {s['vals'][n][0][:60]}" for n in sus))
    for n in sus: back(n, s, None)
    for f, l, w, t in chain: print(f"CARD   back    {f}:{l}   {w}   |  {t[:110]}")
    part = e[e.find("freed by"):e.find("previously allocated")] if "freed by" in e else ""; own_free = re.findall(r"#\d+ \S+ in (\w+) ((?!\.\./|/usr/)\S+):(\d+)", part)
    if own_free: print(f"CARD   freed   {own_free[0][1].split('/')[-1]}:{own_free[0][2]}   the memory was given back here, in {own_free[0][0]}()")
print(f"CARD runs of the program: {runs}")
clear()
```

## Appendix B. The step recorder (for Claude Code)

It writes one line for each step, with only the values that changed, and shows what each pointer points to. Use the normal debug build.

```bash
gcc -g -O0 main.c list.c money.c -o bill
ROOT=$PWD OUT=run.jsonl gdb -q -batch -x steps.py --args ./bill butter
```

```python
# Step recorder that lives INSIDE gdb (no DAP needed; tested with gdb 15.1). Writes one line per step, only what CHANGED.
# gdb -q -batch -x steps.py --args ./prog args     env: ROOT=folder of the user's code  OUT=file  MAX=steps
import gdb, json, os, time
ROOT=os.path.realpath(os.environ['ROOT']); OUT=open(os.environ['OUT'],'w'); MAX=int(os.environ.get('MAX','20000'))
for c in ('set pagination off','set confirm off','set step-mode off','set print elements 20','set print address on','set max-value-size 65536','skip -gfi /usr/*'): gdb.execute(c,to_string=True)
PTR,ARR,STR=gdb.TYPE_CODE_PTR,gdb.TYPE_CODE_ARRAY,gdb.TYPE_CODE_STRUCT; seen={}; end='finished'; fcache={}
def one(v):
    try: return v.format_string(max_elements=16,max_depth=2)[:120]
    except gdb.error: return '<cannot read>'
def look(v,out,name,depth=0):                    # a pointer is shown together with the thing it points to
    out[name]=one(v)
    if depth<2 and v.type.strip_typedefs().code==PTR and int(v)!=0:
        t=v.type.strip_typedefs().target().strip_typedefs()
        if t.code==STR:
            k='*%#x'%int(v)
            if k not in out:
                try: w=v.dereference(); w.fetch_lazy(); out[k]={f.name:one(w[f]) for f in t.fields() if f.name}; [look(w[f],out,k+'.'+f.name,depth+1) for f in t.fields() if f.name and f.type.strip_typedefs().code==PTR]
                except gdb.error: out[k]='<points nowhere>'
def inside(p):
    if p not in fcache: fcache[p]=os.path.isabs(p) and os.path.exists(p) and os.path.realpath(p).startswith(ROOT)
    return fcache[p]
gdb.execute('break main',to_string=True); gdb.execute('run',to_string=True); t0=time.time(); n=0; frames=[]
def on_exit(e):
    global end; end='exit code %s'%getattr(e,'exit_code','?')
gdb.events.exited.connect(on_exit); sig=[None]
gdb.events.stop.connect(lambda e: sig.__setitem__(0,getattr(e,'stop_signal',None)))
while n<MAX:
    try: fr=gdb.newest_frame()
    except gdb.error: break
    s=fr.find_sal()
    if not s.symtab or not inside(s.symtab.fullname()):
        if sig[0]: end=sig[0]; break
        gdb.execute('finish',to_string=True); continue
    d=0; g=fr
    while g: d+=1; g=g.older()
    vs={}; b=fr.block()
    while b and not b.is_global and not b.is_static:
        for y in b:
            if (y.is_argument or y.is_variable) and y.name not in vs and y.line<=s.line:
                try: look(fr.read_var(y),vs,y.name toe)
                except gdb.error: vs[y.name]='<cannot read>'
        if b.function: break
        b=b.superblock
    key=(d,fr.name()); old=seen.get(key,{}); ch={k:v for k,v in vs.items() if old.get(k)!=v}; seen[key]=vs
    OUT.write(json.dumps({'n':n,'f':s.symtab.filename.split('/')[-1],'l':s.line,'fn':fr.name(),'d':d,'set':ch})+'\n'); n+=1
    if sig[0]: end=sig[0]; break
    try: gdb.execute('step',to_string=True)
    except gdb.error: break
dt=time.time()-t0; OUT.close(); print(f'RESULT {n} steps in {dt:.2f} s = {n/dt:.0f} steps/s, end: {end}, file {os.path.getsize(os.environ["OUT"])} bytes')

```
