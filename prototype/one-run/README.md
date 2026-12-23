# One run: the test code behind the new plan

This is **test code**. It shows that the idea works. It is not the product, and it was written again as clean code (`recorder/`, `engine/`). The test programs moved to `tests/bugs` and `tests/odd` of the main folder, so `test.sh` does not find them here any more.

It runs a C program **one time**, writes down every read and every write of the memory, and then works out where a bad value was born. There is no AI in it, only the compiler's own reports and fixed rules.

## Try it

You need Linux, clang 14 or newer with its LLVM tools, and Python 3.

```bash
./test.sh
```

This builds and runs 57 small programs with a planted bug and 15 unusual programs, and prints the score. Use `JOBS=2 ./test.sh` when the computer is busy, and `ALL=1 ./test.sh` to see every line.

Your own program:

```bash
./cj-cc -o myprog myprog.c
```

```bash
DEBUGINFOD_URLS= CJ_FILE=run.rec ./myprog 2> err.txt; python3 read.py ./myprog run.rec --err err.txt --code $?
```

With a Makefile: `make CC=/full/path/to/cj-cc`. With CMake: `-DCMAKE_C_COMPILER=/full/path/to/cj-cc`.

## Files

| File | What it does |
|---|---|
| `cj-cc` | stands in for the C compiler and adds the recorder |
| `rec.c` | the recorder. It is linked into the program and writes 24 bytes for each event |
| `nochecks.c` | three small helpers for `CJ_MODE=fast` |
| `read.py` | reads the recording: steps, loops, calls, values, bug card |
| `dump.py` | prints the raw events, for looking for mistakes in the recorder |
| `tests/set1-first` to `set4-never-seen` | 57 small programs. The right line has the mark `CAUSE`. The reader never looks at it |
| `tests/odd` | threads, fork, signals, longjmp, macros and so on. Does the program still behave the same? |
| `tests/real` | plants bugs in three real Linux tools. The tools are **not** in this folder (other licences). They are read from `/usr/src` if they are there |
| `tests/big` | makes a project with 236,470 lines and one bug, and measures everything |
| `tests/speed` | programs for measuring speed, and two smaller recorders that I compared |
| `screen` | the page `mockups/one-screen.html` is made from this: `python3 screen/pack.py` |

## Settings (environment variables)

| Name | Meaning |
|---|---|
| `CJ_FILE` | where to write the recording. Without it, nothing is recorded |
| `CJ_EVENTS` | how many events to keep. Default: the last 4,194,304 (100 MB) |
| `CJ_WRITERS=1` | also remember for every place in memory who wrote it last, even long before the end |
| `CJ_FIRST=1` | keep the beginning of the run, not the end. Compare needs this |
| `CJ_MODE` (for `cj-cc`) | `check`, `watch` or `fast` |

## Careful

- A recording holds everything the program read, also passwords that were typed in. The file can be read only by you (rights 600). Do not share it.
- The recorder uses fixed memory distances of 64-bit Intel and AMD computers. ARM is not tested.
