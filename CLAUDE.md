# Code Journey: notes for Claude Code

A tool that shows how a C program runs, and where a bad value came from. No AI inside, nothing leaves the computer.
The main plan is `PLAN-v2.md`. `PLAN.md` is the first plan of the owner: never change it.

## Rules
- Very simple English in every text that a user sees, and in answers to the owner. Explain a technical word the first time.
- The tool shows facts and never guesses. If it does not know: "I lost the trail here".
- Never say "it works" without running it. Show the result of the tests.
- Ask before: installing or downloading something, deleting files, pushing or publishing.
- Small commits with clear messages. Never touch the files or the git state of the project that a user follows.

## Folders
- `recorder/` `cj-cc` (stands in for the C compiler), `recorder.c` (linked into the program), `library.def` (library functions that write memory: one line each)
- `engine/` `build` → `run` → `recording` → `journey` (steps, calls, loops, memory) → `card` (uses `trail`, `words`, `values`). `session` puts them together. `elf` and `dwarf` read names and types from the program file.
- `viewer/` the screen (browser and VS Code use the same files), `cli/` the command `cj`, `extension/` VS Code
- `tests/unit` normal tests, `tests/bugs` 57 programs with one planted bug each, `tests/odd` 15 healthy unusual programs, `tests/real` bugs in real programs that are only read from this computer
- `prototype/` the first test code. Not used any more.

## Commands
- `npm test` everything. `npm run unit`, `npm run bugs`, `npm run odd`, `node tests/real/card.js`
- `node cli/cj.js run file.c arguments`
- On a busy computer: `JOBS=2 nice -n 10 npm test`

## Things to know
- Plain JavaScript (CommonJS) without a build step and without any package. Types are written as JSDoc.
- `DEBUGINFOD_URLS` must stay empty for every program that we start: otherwise some tools ask a server on the internet.
- The event before a write is recorded BEFORE the write happens. The value is filled in at the next event (`finish_write`).
- A rule for the card may only be added if it is true for programs in general. The score tests must not get worse.
