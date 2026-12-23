# Code Journey

**Press Run on a normal program in Python, JavaScript, Java, C or C++ and see what happened.** If it fails, you see where it stopped, which value was bad, and the lines that value came through. If it does not fail, you can watch it run: every step, every loop round, every value.

No AI. No breakpoints. Nothing leaves your computer.

![A Java program: line 21 is yellow, because the bad value began there. Line 23 is red, because the program stopped there](docs/pictures/java.jpg)

> "Code Journey" is a working name. It is not published yet.

## What it does

**1. Find the bug.** The program runs once and is recorded. Then the tool follows the bad value back, from the crash to the line where it began.

```text
$ cj run Phones.java

  CRASH   book.find(name) is null, and null has no .phone()

  Phones.java:23   System.out.println(name + ": " + book.find(name).phone());
      book.find(name) = null

  How it got there   (★ look here first)
    Phones.java:15  return null;                          null is given back here
    Phones.java:13  if (c.name().equals(name)) return c;  this check compares "ann" with "Ann".
                                                          They are almost the same, but not the same
  ★ Phones.java:21  book.add("ann", "123");               name = "ann" was given to Phones.add() here
```

No error message, but the result is wrong? Say what you expect:

```text
$ cj run --expect 6 basket.js

  WRONG RESULT   printed "24", expected "6"

  How it got there   (★ look here first)
    basket.js:8   sum += item.price;                      sum became "24" here
    basket.js:22  basket.add(name, await load(name));     price = "4" was given to Basket.add() here
  ★ basket.js:16  return { tea: 2, cup: '4' }[name];      .cup = "4" was copied here
```

It also says in simple words what this kind of mistake means and what people usually check. These explanations are a fixed list, not a guess about your program.

**2. Watch it run.** Go forward and back, one step or one loop round at a time. One sentence says what each step does. Click a value to see who set it.

![Sorting: the current loop round, the array as boxes, and a table of all rounds](docs/pictures/loop.png)

**3. Compare two runs** (only C and C++ until now). An input that works against one that fails, or your code now against your last commit. You see the first place where they are different.

```text
$ cj compare --good bread --bad butter bill.c

  ★ bill.c:26  if (strcmp(it->name, name) == 0)
      bread   then line 27: return it;
      butter  then line 28: it = it->next;
```

## Try it

**Without installing:** open the demo page `docs/demo/index.html` (seven small recorded runs in C, Python, JavaScript and Java).

**With your own program.** You need Linux on a normal PC (x86-64) and [Node.js](https://nodejs.org) 18 or newer. Then only the language that you use:

| Language | What must be there | Tested with | What it understands |
|---|---|---|---|
| Python | Python 3.8 or newer | only 3.12 | files, modules, packages, `async`, threads, your `.venv` |
| JavaScript | Node.js 18 or newer | only 20 | files, `require` and `import`, `await`, classes, timers, small servers |
| Java | a JDK 17 or newer | only 21 | single files, packages, Maven and Gradle folders (`src/main/java`), `.jar` files in `lib/` |
| C and C++ | clang 14 or newer (`sudo apt install clang`) | only 18 | single files, Makefiles, CMake, `.so` files of your own |

There are no other parts to install. In the folder of this project:

```bash
node cli/cj.js doctor
```

```bash
node cli/cj.js run docs/examples/school.py
```

```bash
node cli/cj.js open
```

**In VS Code** (1.106 or newer): make the extension file and install it. Then open a file and press the Journey button at the top right.

```bash
node extension/pack.js && code --install-extension code-journey-0.1.0.vsix
```

C and C++ projects that are built in another way need a small `journey.json`: `{ "build": "./build.sh {cc}", "run": "./bill butter" }`.

## How good is it?

We plant a bug, write down the right line **before** the first run, and then look at the card.

**New programs.** The fairest number: 30 new small programs, 10 for each language, saved in git before the tool saw them.

| First try, nothing tuned | Bugs | Right line first | On the card | Missed |
|---|---|---|---|---|
| Python | 10 | 7 | 2 | 1 |
| JavaScript | 10 | 7 | 1 | 2 |
| Java | 10 | 7 | 1 | 2 |

**All programs.** These programs were also used to make the rules better, so the numbers are higher than for a program that the tool has never seen.

| | Bugs | Right line first | On the card | Further back | Missed |
|---|---|---|---|---|---|
| Python, small programs | 71 | 48 | 9 | 13 | 1 |
| JavaScript, small programs | 90 | 73 | 10 | 5 | 2 |
| Java, small programs | 82 | 63 | 4 | 11 | 4 |
| C++, small programs | 28 | 16 | 3 | 4 | 5 |
| C, small programs | 57 | 43 | 10 | 2 | 2 |
| Real C programs, **crash** | 19 | 11 | 4 | 1 | 3 |
| Real C programs, stops with its own error message | 13 | 2 | 3 | 2 | 6 |
| Real C programs, **wrong result** | 13 | 0 | 2 | 1 | 10 |
| Real C programs, never ends | 1 | 0 | 1 | 0 | 0 |

So: **good for crashes, and good for small programs. Weak for wrong results in big programs.** We have planted bugs in real programs only for C. For the other languages we do not know this number yet. Two of the bugs in the real programs were not planted by us: they were really there.

For wrong results in C and C++ use **Compare**. We compared the program before and after the bug was planted, with the same input. The first difference was the right line in **37 of 44** bugs, and at most three lines beside it in 1 more.

**Healthy programs** must not get a false alarm and must print exactly the same as without us. This is true for 123 of 123 unusual small programs (67 in C and C++, 21 in JavaScript, 20 in Python, 15 in Java: threads, signals, generators, streams, a changed output …), for 5 of 5 runs of real C programs, and for a run of a real Java project with 35,000 lines.

**Speed:** from Enter to the card 0.3 to 0.8 seconds for a small program. A C project with 236,000 lines: about 16 seconds for the first build, then about 2 seconds after a change. A Java project with 35,000 lines: about 7 to 9 seconds after a change, 1 to 2 seconds if nothing changed. (Measured on a normal PC that was also busy with other work.)

## What it cannot do

- Only Linux on x86-64. No Windows, no Mac yet. No TypeScript, Go, Rust, C# yet.
- Recording makes a program slower: 30 to 130 times in C if it only calculates. JavaScript and Java lose more, because they are normally very fast: a loop with 3 million rounds needs 4 to 9 seconds. Programs that run for many minutes are too much.
- It keeps the last part of a long run (2 to 4 million events). If the beginning is lost, it says so.
- It follows **your** code. Libraries and packages of other people run normally, but you do not see their steps. If they change a value, it says: *"I did not see who did it"*.
- JavaScript: no pages in a browser, no worker threads, no code from `eval`, no test programs like jest.
- Java: it is compiled two times, so the first start of a big project takes some seconds. Maven and Gradle are not started: the `.jar` files must be in `lib/`, `libs/` or `target/dependency`, or named in `journey.json`.
- Compare knows only C and C++.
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
| [Python Tutor](https://pythontutor.com/c.html) | draws the memory of small programs (Python, Java, JavaScript, C, C++), on a web page | 10-second limit, and it does not say where a bad value came from |

What we did not find: a free tool that works only on your own computer, starts with one click, and **by itself** shows the way of the bad value in simple words.

## Safety

The tool starts real programs, so use it only with code that you trust. A recording can hold passwords: it stays in `.journey/` in your project, only you can read it, git ignores it, and it is deleted after a week. More in [SECURITY.md](SECURITY.md).

## How it works

Every language has its own small **recorder**. It writes a diary while your program runs: every read, every write, every decision, every call. Your files are never changed.

- **C and C++:** `cj` builds the program a second time with clang, in its own folder. The compiler puts in the reports.
- **Python and JavaScript:** your code gets the reports in memory, while it is loaded.
- **Java:** a changed copy is compiled into its own folder.

The program runs **once** for the recording. (A small C program that changes nothing outside runs one more time, to look for values that were never set. `--once` turns this off.) Then the engine reads the diary and builds the data again for every step. To find where a value began, it asks: who wrote this place last? And where did that value come from? The screen is the same for all languages.

It is plain JavaScript, plus small recorders in C, C++, Python and Java, without any package. How to help: [CONTRIBUTING.md](CONTRIBUTING.md). Licence: MIT.
