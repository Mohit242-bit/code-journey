# How to help

You need Linux, Node 18 or newer and clang 14 or newer. The tests for Python and Java are left out if you do not have Python 3.8 or a JDK 17. There is nothing to install and nothing to build:

```bash
npm test
```

`npm test` runs in about five minutes. Two more tests need more: `npm run window` (starts a hidden VS Code) and `node tests/big/run.js` (makes a project with 236,000 lines).

Nobody has to install packages, and there are none. Please keep it like that.

**Good first tasks**

- **Teach the tool a library function.** If a function writes into memory and the tool does not know it, add one line to `recorder/library.def`. The top of that file explains how.
- **Send a program where the card is wrong.** Make it as small as you can, put it into `tests/bugs/`, and mark the right line with `/*CAUSE*/`. The first line can hold the input and the right result: `// IN 10,20 OUT 30`. For Python, JavaScript and Java the mark is `# CAUSE` or `// CAUSE`, and the first line is `// OUT "30"`, `// crash` or `// hang`.
- **Explain a mistake better.** The fixed texts for beginners are in `engine/advice.js` (C, C++) and `engine/tape/advice.js` (Python, JavaScript, Java).

- **Try "Why?" on your own program.** `cj why "the wrong text"`. If it ends with "I lost the trail here", or at a wrong line, send us the smallest program that shows it. The biggest open points stand in [docs/WEAK-SPOTS.md](docs/WEAK-SPOTS.md).

**Rules for the bug card**

1. The card shows facts from the recording. It never guesses.
2. A new rule must be true for programs in general, not only for one test.
3. `npm run bugs` must not get worse, and `npm run odd` must show no false alarm.

**A new language** needs a recorder that writes the same diary (the words are explained at the top of `engine/tape/read.js`), one entry in `engine/tape/languages.js` and one file with its words, like `engine/tape/python.js`. The screen and the search for the bad value stay the same.

Please write all texts for users in very simple English.
