# Code Journey: notes for Claude Code

A tool that shows how a program runs (C, C++, Python, JavaScript, Java), and where a bad value came from. No AI inside, nothing leaves the computer.
The main plan is `PLAN-v2.md`. `PLAN.md` is the first plan of the owner: never change it.

## Rules
- Very simple English in every text that a user sees, and in answers to the owner. Explain a technical word the first time.
- The tool shows facts and never guesses. If it does not know: "I lost the trail here".
- Never say "it works" without running it. Show the result of the tests.
- Ask before: installing or downloading something, deleting files, pushing or publishing.
- Small commits with clear messages. Never touch the files or the git state of the project that a user follows.

## Folders
- `recorder/` `cj-cc` (stands in for the C compiler), `recorder.c` (linked into the program), `library.def` (library functions that write memory: one line each)
- `engine/` `build` → `run` → `recording` → `quiet` (lines that touch no memory) → `journey` (steps, calls, loops, memory, threads) → `card` (uses `trail`, `words`, `values`). `advice` = the fixed table of explanations. `session` puts them together. `elf` and `dwarf` read names and types from the program file and its libraries (each library has a `shift`, so there is one address space).
- `recorder/python`, `recorder/javascript`, `recorder/java` write a diary (text). `engine/tape/` reads it for all three: `read` (the words of the diary are explained there) → `play` (steps, calls, loops, objects) → `story` (sentences) → `trail` (where does a value come from) → `card` (uses `often` = rules for every language) → `view` (answers the questions of the screen). `languages.js` = how to find and start each language. `python.js`, `javascript.js`, `java.js` (+ `java-odd`, `java-syntax`, `java-build`) = its words and its own mistakes. `advice.js` = the fixed explanations
- `engine/compare.js` walks through two runs at the same time (`lines` = which old line is which new line, `git` = takes an older version out of git, only reads)
- `viewer/` the screen (browser and VS Code use the same files), `cli/` the command `cj`, `extension/` VS Code (`worker.js` does the work in its own thread, `pack.js` makes the .vsix). `docs/make-demo.js` makes the demo page `docs/demo`
- `tests/unit` normal tests, `tests/bugs` 57 programs with one planted bug each, `tests/odd` 50 unusual programs that are (almost all) healthy: same output, no false alarm, every calculated value is checked, `tests/bugs-tape.js` and `tests/odd-tape.js` do the same for Python, JavaScript and Java (sets `py1` to `java3`; the third sets were saved in git before their first run), `tests/real` bugs in real programs that are only read from this computer
- `tests/window` a hidden real VS Code, `tests/big` a project with 236,000 lines
- `prototype/` the first test code. Not used any more.

## Commands
- `npm test` everything. `npm run unit`, `npm run bugs`, `npm run odd`, `npm run window`, `node tests/real/card.js`, `node tests/real/compare.js`
- `node cli/cj.js run file.c arguments` (also `file.py`, `file.js`, `File.java`)
- `node tests/bugs-tape.js java3 LinkedStack --card` one program of a set, with the whole card
- On a busy computer: `JOBS=2 nice -n 10 npm test`

## Things to know
- Plain JavaScript (CommonJS) without a build step and without any package. Types are written as JSDoc.
- `DEBUGINFOD_URLS` must stay empty for every program that we start: otherwise some tools ask a server on the internet.
- The recorder replaces library functions with `--wrap`. Its own calls go through these too: set `busy = 1` around them.
- A new library function that writes memory: one line in `library.def`. If it fills another argument than the first: also `SECOND` in `engine/source.js`.
- A LOAD that shows another value than the one that we calculated is remembered in `journey.unseen`: "changed by code that I cannot see".
- The event before a write is recorded BEFORE the write happens. The value is filled in at the next event (`finish_write`).
- Java: the recorder is compiled once into `~/.cache/code-journey`. The program is compiled two times: as it is, and with our notes (`CJ_SHOW=1` shows the changed text, `CJ_WHY=1` why a note was not possible).
- A Java program is stopped through the file `stop` in the folder of the run (SIGABRT would end it without its last words).
- After a long run is cut, the diary begins with `R` and the open calls. A loop that began before that is `late`: never tell the number of its round.
- `engine/source.js` holds the texts of ONE version at a time. Before reading names of another run: `source.remember(run.sources)`.
- After a change in `viewer/`: `node docs/make-demo.js`, because the demo page has copies.
- A rule for the card may only be added if it is true for programs in general. The score tests must not get worse.
