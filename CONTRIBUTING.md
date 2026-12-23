# How to help

You need Linux, Node 18 or newer and clang 14 or newer. There is nothing to install and nothing to build:

```bash
npm test
```

`npm test` runs in about a minute. Two more tests need more: `npm run window` (starts a hidden VS Code) and `node tests/big/run.js` (makes a project with 236,000 lines).

Nobody has to install packages, and there are none. Please keep it like that.

**Good first tasks**

- **Teach the tool a library function.** If a function writes into memory and the tool does not know it, add one line to `recorder/library.def`. The top of that file explains how.
- **Send a program where the card is wrong.** Make it as small as you can, put it into `tests/bugs/`, and mark the right line with `/*CAUSE*/`. The first line can hold the input and the right result: `// IN 10,20 OUT 30`.

**Rules for the bug card**

1. The card shows facts from the recording. It never guesses.
2. A new rule must be true for programs in general, not only for one test.
3. `node tests/bugs.js` must not get worse, and `node tests/odd.js` must show no false alarm.

Please write all texts for users in very simple English.
