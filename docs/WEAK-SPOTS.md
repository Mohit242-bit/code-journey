# Every weak spot, and what we do about it

Written on 24 December 2026. For each weak spot: what is the problem, why is it hard, what did we do, and how good is it now. The numbers come from our own tests. Where we did not measure, it says so.

## 1. What does a person need who looks for a bug?

We read studies about people who look for bugs (the list is at the end). The most useful facts:

- **Showing the right line is not enough.** In one study only 1 of 10 people stopped at the wrong line when the tool showed it to them. People also need the values, and the reason.
- **People ask "why did this NOT happen?"** In one study 68 of 100 questions began with "why didn't …". Most tools cannot answer that.
- **A good explanation names 3 or 4 places**, not one: where it began, how it went on, where it was seen.
- **One of three repairs only changes a check** (an `if`, or the end of a loop). So the tool must also explain checks, and not only values.
- **About one of ten wrong results is found by comparing** with a run that works.
- **People stop using a tool** if it is slow, if it is hard to start, or if it is hard to learn.
- Be careful: in a study from 2025 with 20 people, a tool that can go back in time did **not** make them faster. They only started the program less often. So "record everything" alone is not enough. The tool must lead the person.

These are the questions of a person who looks for a bug, and what answers them now:

| The question | The answer in this tool |
|---|---|
| Where did it stop? | The card, red line |
| Which value was bad? | The card, "book.find(name) = null" |
| Where does this value come from? | The card, yellow line. Or click on any value |
| The result is wrong. Where do I begin? | **New:** "This is wrong. Why?" |
| Why did this line not run? | **New:** click on the line, or `cj why file:line` |
| Something is missing in the output | **New:** "Is something missing at the end?", or `cj why --end` |
| It worked yesterday. What is different? | Compare. **New:** also for Python, JavaScript and Java |
| My test is red | **New:** give the test file to `cj run`. Only the first red test is recorded |
| What does this loop do? | Watch: round by round, with all values |
| Is it repaired now? | Run again, or Compare with the run before |

## 2. Wrong results in big programs

**The problem.** The program does not crash. It only prints something wrong. In real C programs the card found 0 of 13 such bugs. For the other languages we had never measured it.

**Why it is hard.** Nobody told the computer what is right. In a program with 10,000 steps, all of them look normal. A tool without AI cannot know what you wanted, and it must not guess.

**First we measured it.** We planted 53 bugs in real Python, JavaScript and Java programs: 41 in 9 programs, where the output is wrong, and 12 in 3 projects that have their own tests. We wrote down the right line before the first run. The card alone was very weak: **0 of 41** wrong results had the right line first. In the projects with tests it was 0 of 11 (the tests did not notice one of the 12 bugs). So the card alone cannot do it, and we do not hide that.

**What we did.** Two ways that need no guess:

1. **Compare.** The old code works and the new code does not. We run both and walk through them at the same time. The first difference is the place to look.
2. **"This is wrong. Why?"** You click on the wrong text. The tool shows the line that made it, and the values that it used. You say which one is wrong. After some clicks you stand at the line where right things go in and a wrong thing comes out. The person knows what is right, and the tool knows what happened. (The idea is known in science as "algorithmic debugging" and from a tool called Whyline.)

**How good is it now?** The same planted bugs in real programs:

| | Card alone | "Why?" | Compare |
|---|---|---|---|
| First half, 20 bugs. Used to make the tool better | 0 of 20 | 20 of 20 | 20 of 20 |
| Second half, 21 bugs, **first try** | 0 of 21 | **10 of 20** | **18 of 21** |
| Second half, after we repaired what it showed us | 0 of 21 | 13 of 20 | 20 of 21 |
| Red tests of networkx, jsonschema and mpmath, 11 bugs | 0 of 11 | not measured | 11 of 11 |

The row "first try" is the honest one: a new program that the tool has never seen. ("Why?" has 20 and not 21 bugs in the second half: one bug changes nothing in the output, so there is nothing to ask.)

**Be careful with the "Why?" numbers.** In this test a small program gives the answers, and it always knows which value is right. A real person does not always know that. With real people we did not test it.

**Still weak.** In 7 of the 20 the way ended at another line. The reasons: more than one value was wrong and the other one was chosen, a template language wrote code that we cannot see, or only the order in a dictionary was wrong.

**"Why?" for C and C++ (25 December 2026).** It works in the browser, in the terminal and in VS Code. In small programs it is good, in big programs it is weak:

| | Right line |
|---|---|
| 85 small C and C++ programs: is there a way of answers to the right line? | 84 of 85 |
| 44 bugs in real C programs, **first try** | **7 of 44** |
| 24 of these bugs, after we used them to repair the tool and the test | 15 of 24 |
| The other 20, not looked at before this run | **4 of 20** (before the repair: 3 of 20) |
| All 44: is there any way of answers to the right line? (all buttons tried) | 36 of 44 |

What this means: the repairs helped with the bugs that we looked at, and almost not at all with new ones. The way to the right line is usually there, and often short (1 to 5 answers). But a line in C uses many values at the same time, the message often comes far away from the mistake, and the small program that gives the answers often takes another button. We do not know yet if a person chooses better.

**What to do next here:** better order of the buttons, and a test with real people. Until then: Compare is much stronger for C (37 of 44).

## 3. Compare was only for C and C++

**The problem.** The best way to find a wrong result was missing for three of five languages.

**Why it was hard.** Things have other numbers in every run. A set in Python can have another order in every run. Code moves to other lines when you change it.

**What we did.** Compare works for all five languages now: old and new code, a good and a bad input, or a saved run and now. If values change in every run (the time, random numbers, places in memory), the tool runs the first side again and leaves these values out.

**How good is it now?** 40 of 41 wrong results in real Python, JavaScript and Java programs: right line first. The Python part was measured three times, always with the same result. In real C programs: 37 of 44.

## 4. "Why did this line not run?"

**The problem.** People ask this most, and nothing answered it.

**What we did.** Click on a line that did not run. The tool looks for the check that said no, and shows the values of this check. If the function was never called, it shows the places that could call it. If a `return` or an error came before, it says that.

It works for all five languages (C and C++ since 25 December 2026).

## 5. Tests as programs

**The problem.** In real projects nobody starts "the program". People start tests, and one of 500 is red.

**What we did.** Give the test file to `cj run`. First all tests run at normal speed. Then only the first red one is recorded. It works with `pytest`, `unittest` and the test runner inside Node.js.

**Still open.** Jest, Vitest, Mocha and JUnit are not supported.

## 6. Speed

**The problem.** Python changed the text of every file again at each start. In a project with 286 files that alone took 7 to 8 seconds.

**What we did.** The changed code is kept in `.journey/cache`. The same project needs 2.8 seconds now after the first time. A red test in networkx: 12 seconds the first time, 6.6 seconds after that. Before, it did not finish in 30 seconds.

**Still open.** JavaScript does not keep its changed code yet. A big Java project needs 7 to 9 seconds after a change. A program that only calculates is still 30 to 130 times slower in C. That is the price for writing down every step.

## 7. TypeScript

**The problem.** Very many JavaScript projects are written in TypeScript (JavaScript with types).

**What we did.** Node.js 22.18 and newer can take the types away by itself. We use that, so there is nothing to install. `enum` and `private` in a constructor work too.

**Still open.** `namespace` and decorators (`@something` above a class) give a clear message and stop. Files with HTML inside (`.tsx`, `.jsx`) do not work.

## 8. Not started

| What | Why it is not there | What it needs |
|---|---|---|
| Windows and Mac | The recorder for C uses things that only Linux has. For Python, JavaScript and Java it could work, but nobody tried | A Windows computer and a Mac for the tests |
| Go, Rust, C# | Every language needs its own recorder | About as much work as Java |
| JavaScript in a web page | The program runs in the browser and not in Node.js | A way into the browser |
| Programs that run for many minutes | We keep only the last 2 to 4 million events | Recording only a part that you choose |
| Test with real people | Only our own tests until now | Five friends and one hour |

## 9. Too much on the screen

- **The problem:** the first screen showed everything at once: calls, code, values, time line and many strong colours. Good for an expert, too much for a first look.
- **Done (25 December 2026):** the screen begins with the answer, the lines that matter and one main button. "Explore the run" opens the rest. No function was taken away. On our sorting example there are 6 buttons at the start, and 21 after "Explore the run".
- The colours are those of VS Code (Dark 2026 and Light 2026). Inside VS Code they come from the theme of the user. Every text colour has a contrast of at least 4.5 to 1 on every background that we use (measured, for the two themes of the browser page).
- **Not known yet:** if people really find the bug faster. For that we need a test with real people.

## 10. Things we found on the way

- Java: `if (true)` and other checks that are always the same had no question in the recording. Who stood on exactly this line got an error. A test found it only by luck, about one time in six. Repaired, and this test now looks at every step.
- Python mixed up the names of fields between two files, since the changed code was kept. Compare showed it in a real program. Repaired, with a test.
- **A false value in Python.** Python gives new things the memory of old ones. A new, empty dictionary inside another one could show the content of an old one that was gone. In our test the old recorder was wrong in all 30 calls. We found it because Compare gave another answer in some runs. Repaired, with a test.
- Compare could name a false difference in Python, if a set of objects had the same order two times by chance. This was in about 3 of 100 runs. Now the second look moves the memory on purpose. After that: 0 of 720.
- A value that came through `yield`, `*args` or a property could end at the wrong line. Repaired, with tests.

## 11. What we read

- [Ko and Myers: Whyline, "why did" and "why didn't" questions](https://faculty.washington.edu/ajko/papers/Ko2010WhylineImplementation.pdf)
- [Notes about the Whyline study](https://www.cs.ubc.ca/wiki/do/view/SPL/Sept262005Reviews?raw=on)
- [Parnin and Orso: do tools that show the line help programmers?](https://web.eecs.umich.edu/~weimerw/2018-481/readings/debugging-helping.pdf)
- [DBGBench: how 12 professionals find bugs](https://www.st.cs.uni-saarland.de/debugging/dbgbench/dbgbench.pdf)
- [A grounded theory of debugging in professional software engineering practice, 2026](https://arxiv.org/html/2602.11435v1)
- [On the dichotomy of debugging behavior among programmers, 2018](https://www.spinellis.gr/pubs/conf/2018-ICSE-debugging-analysis/html/BSSZ18.pdf)
- [A study with a debugger that goes back in time, 2025](https://mason.gmu.edu/~rwang29/assets/pdf/VLHCC25-omniscient-debugging.pdf)
- [Robert O'Callahan: print debugging should go away](https://robert.ocallahan.org/2021/04/print-debugging-should-go-away.html)
- [Wallaby: values beside the code](https://wallabyjs.com/docs/intro/vs-code/)
- [Combining dynamic slicing and spectrum-based fault localization, 2025](https://drops.dagstuhl.de/storage/01oasics/oasics-vol136-dx2025/html/OASIcs.DX.2025.3/OASIcs.DX.2025.3.html)
- [An empirical study of fault localization in Python programs, 2024](https://arxiv.org/pdf/2305.19834v1)
