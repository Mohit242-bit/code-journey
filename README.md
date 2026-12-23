# Code Journey

**Press Run on a normal C program and see what happened.** If it fails, you see where it stopped, which value was bad, and the lines that value came through. If it does not fail, you can watch it run: every step, every loop round, every value.

No AI. No breakpoints. Nothing leaves your computer.

![A crash in VS Code: the line where the bad value began is yellow, the line where the program stopped is red](docs/pictures/crash.png)

> "Code Journey" is a working name. It is not published yet.

## What it does

**1. Find the bug.** The program runs once and is recorded. Then the tool follows the bad value back, from the crash to the line where it began.

```text
$ cj run bill.c milk butter

  CRASH   used an empty pointer (NULL)

  bill.c:36   return it->price * count;
      it = NULL

  How it got there   (★ look here first)
    bill.c:35  struct item *it = find(name);  given back by find()
  ★ bill.c:30  return NULL;                   NULL is given back here
    bill.c:25  while (it) {                   this decided that the line runs
```

It also says in simple words what this kind of mistake means and what people usually check, and what the compiler already warns about. These explanations are a fixed list (`engine/advice.js`), not a guess about your program.

**2. Watch it run.** Go forward and back, one step or one loop round at a time. One sentence says what each step does. Click a value to see who set it.

![Sorting: the current loop round, the array as boxes, and a table of all rounds](docs/pictures/loop.png)

**3. Compare two runs.** An input that works against one that fails, or your code now against your last commit. You see the first place where they are different.

```text
$ cj compare --good bread --bad butter bill.c

  ★ bill.c:26  if (strcmp(it->name, name) == 0)
      bread   then line 27: return it;
      butter  then line 28: it = it->next;
```

## Try it

**Without installing:** open the demo page `docs/demo/index.html` (four small recorded programs).

**With your own program.** You need Linux on a normal PC (x86-64), [Node.js](https://nodejs.org) 18 or newer and clang 14 or newer (`sudo apt install clang`). There are no other parts to install. In the folder of this project:

```bash
node cli/cj.js doctor
```

```bash
node cli/cj.js run docs/examples/bill.c milk butter
```

```bash
node cli/cj.js open
```

**In VS Code** (1.106 or newer): make the extension file and install it. Then open a C file and press the Journey button at the top right.

```bash
node extension/pack.js && code --install-extension code-journey-0.1.0.vsix
```

It understands single `.c` files (it finds the other files that belong to them), Makefiles, also those that call `gcc` by name, and CMake. Libraries (`.so`) and plug-ins of your own project are followed too. For other projects write a small `journey.json`: `{ "build": "./build.sh {cc}", "run": "./bill butter" }`.

## How good is it?

We plant a bug, write down the right line **before** the first run, and then look at the card.

| | Bugs | Right line first | On the card | Further back | Missed |
|---|---|---|---|---|---|
| Small programs (they were also used to build the rules) | 57 | 43 | 9 | 3 | 2 |
| Real programs, **crash** | 19 | 11 | 4 | 1 | 3 |
| Real programs, stops with its own error message | 13 | 2 | 3 | 2 | 6 |
| Real programs, **wrong result** | 13 | 0 | 2 | 1 | 10 |
| Real programs, never ends | 1 | 0 | 1 | 0 | 0 |

So: **good for crashes, weak for wrong results.** The last two groups of ten bugs were new for the tool. On its very first try the right line came first in **none of these 20**. Most of them were wrong results or error messages in parsers. The table shows the numbers after general improvements.

For wrong results use **Compare**. We compared the program before and after the bug was planted, with the same input. The first difference was the right line in **37 of 44** bugs, and at most three lines beside it in 1 more.

Healthy programs must not get a false alarm and must do exactly the same as without us: true for 50 of 50 unusual small programs (threads, `fork`, signals, `longjmp`, a changed `stdout` …) and for 5 of 5 runs of real programs. In the 50 small ones we also compare every value that we calculate with the value that the program really read.

The real programs are six small tools from the Linux kernel sources. Two of the bugs were not planted by us: they were really there.

**Speed:** from Enter to the card about 0.4 seconds for a small program. A project with 236,000 lines: about 15 seconds for the first build, then about 2.5 seconds after a change (measured on a normal PC that was also busy with other work).

## What it cannot do

- Only C, only Linux on x86-64. No C++, no Windows, no Mac yet.
- Recording makes a program slower: 30 to 130 times if it only calculates. Programs that run for many minutes are too much.
- It keeps the last 4 million events. If the beginning is lost, it says so.
- If a project also has C++ files, they are built, but you see nothing of them. The same is true for libraries that you did not build yourself.
- If something changes a value that we cannot see (for example a library), it says: *"changed by code that I cannot see"*.
- To protect your computer: a program that takes too much memory is stopped, and a recording needs at most about 250 MB on the disk.
- It shows facts from the recording and never guesses. Sometimes this means: *"I lost the trail here."*

## Are there other tools like this?

Yes, and some of them are very good. The idea to record a program and go back is not new. This is what we found in December 2026. Please tell us if something is wrong.

| Tool | What it does | What is different here |
|---|---|---|
| [CodeTracer](https://github.com/metacraft-labs/codetracer) | records a program, shows loops and where a value came from, many languages | its recorder for C is not open source, and free use is limited per day |
| [Pernosco](https://pernos.co/) | shows where a value came from, for very big programs | works in the cloud and costs money |
| [rr](https://rr-project.org/) with gdb | free, very exact, goes back in time | you ask every question yourself, by typing commands |
| [Undo](https://undo.io/) | goes back in time in very big programs | for companies |
| [Python Tutor](https://pythontutor.com/c.html) | draws the memory of small C programs, on a web page | 10-second limit, and it does not say where a bad value came from |

What we did not find: a free tool that works only on your own computer, starts with one click, and **by itself** shows the way of the bad value in simple words.

## Safety

The tool starts real programs, so use it only with code that you trust. A recording can hold passwords: it stays in `.journey/` in your project, only you can read it, git ignores it, and it is deleted after a week. More in [SECURITY.md](SECURITY.md).

## How it works

`cj` builds your program a second time with clang, in its own folder. Your files are never changed. The compiler puts in a small report for every read, every write and every decision. The program runs **once** for the recording. (A small program that changes nothing outside runs one more time, to look for values that were never set. `--once` turns this off.) Then the engine walks through the recording and builds the memory again for every step. To find where a value began, it asks: who wrote this place last? And where did that value come from?

It is plain JavaScript and one C file, without any package. How to help: [CONTRIBUTING.md](CONTRIBUTING.md). Licence: MIT.
