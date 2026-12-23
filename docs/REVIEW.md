# Review of PLAN.md

## Update, 23 December 2026

I tested a second way to build the engine: run the program **once** and record everything, with clang instead of a debugger. It is better, so I wrote a new plan: [PLAN-v2.md](../PLAN-v2.md). `PLAN.md` is still unchanged.

What happens to the 8 points of the first review (below):

| # | Point | Now |
|---|---|---|
| 1 | Typo in Appendix B | Not needed any more. The new recorder replaces it |
| 2 | Typed input was lost in the second run | Solved. There is only one run |
| 3 | Runs can differ | Solved for the card. Compare still needs two runs |
| 4 | Variables that were never set are missed | Half solved. 3 of the 57 small programs have this bug, and the card finds 2 of them. clang's second check (MemorySanitizer) finds all 3. It must be built into the tool |
| 5 | The program runs many times and repeats its side effects | Solved. One run |
| 6 | Programs that never end | Solved. The recording survives a hard stop |
| 7 | "Born at" is not one clear line | New rule: the card shows the way of the value, not one claim |
| 8 | The name is taken | **Still open** |

New things that I found:

- **The tool asked a server on the internet.** Ubuntu sets `DEBUGINFOD_URLS`, and the LLVM tools use it. It must always be switched off.
- **Real code is much harder than small test programs.** In real code that it had never seen, the first try found 10 of 26 bugs. After general fixes it is 18 of 26.
- **"Wrong result" is the weak place.** In real code the card found 0 of 5. Comparing with the code before the change helps: it found 5 of the 8 missed bugs exactly.
- **False claims are worse than no answer.** The test code once blamed the output file. Now it says "I lost the trail here".

All numbers, and what is not tested, are in part 3 and part 6 of the new plan. The test code is in [prototype/one-run](../prototype/one-run/README.md).

---

## First review, 22 December 2026

Checked on 22 December 2026 on this computer (gdb 15.1, gcc 13.3, Ubuntu). `PLAN.md` is unchanged. Everything here is a proposal.

"Tested" means I ran it. "Reasoned" means I did not test it.

### What works (tested)

- The Appendix A engine finds `list.c:17` in the bill example: 3 runs of the program, 0.7 seconds.
- It also works when a folder name has a space.
- Wrong output works on a small example, with gcc and with clang.
- The Appendix B recorder works after one typo is fixed (see 1).

### Must fix

| # | Problem | How I know | Proposed fix |
|---|---|---|---|
| 1 | Appendix B does not start. It has a typo: `y.name toe)`. | Tested | `y.name)` |
| 2 | **Wrong answer when the program reads typed input (`scanf`).** Only the first run gets the input. Runs after it get nothing. The card then said the value "came from outside". | Tested | Save the input to a file and give it to every run. Tested: it then finds the right line. |
| 3 | The engine does not check that each new run stops at the same place. Plan 5.8 asks for this, but Appendix A does not do it. This is why problem 2 was silent. | Tested | Check after every run. If different, say "I lost the trail here". |
| 4 | **Variables that were never set are missed.** The program printed a wrong result and the tool said "finished without an error". | Tested | Add a second check. clang's MemorySanitizer found the line in the same program. |
| 5 | **The program runs many times** (3 to 8 in my tests). If it writes files, sends mail or changes a database, that happens every time. My test program wrote its log line 3 times. | Tested | Warn before the first run. Offer to run in a copy of the folder. |
| 6 | Programs that never end make the engine hang. | Tested | Already planned for Phase 1. Must be done early, because it blocks the tests too. |
| 7 | "Born at" is not one clear line. For the wrong tax program, the walk listed 4 lines. The real cause was the second, not the last. | Tested | Define the rule for the main line. Count two scores: "main line is right" and "right line is in the list". |
| 8 | The name is taken. A "Code Journey" extension exists on the VS Code Marketplace, and "codejourney" is used on npm and PyPI. | Tested | Choose a new name (below). |

### Missing from the plan

**File formats**
- `card.json` has no place for: expected and printed output, "build failed", "different on each run", or how sure the tool is.
- `run.journey` has no event for "memory was given back" and no "not set yet" mark. The screen in part 4 needs both.
- Part 5.5 uses a different build to look inside. A bug can act differently there. The tool must compare the stopping line of both builds.

**Safety**
- `journey.json` holds commands. A project from the internet could put a bad command there. Show the command and ask before the first run.
- Appendix A writes to fixed files in `/tmp`. Two runs at once would mix. Use a private folder for each run.

**Computers**
- The engine reads the register `rbp` and fixed stack addresses, so it only works on Intel and AMD 64-bit Linux. ARM needs work. (Reasoned, from the code)
- Watchpoints may be missing in some virtual machines and containers. Check at the start and say so clearly. (Reasoned)
- Add a command `cj doctor` that checks gdb, gcc and watchpoints, and prints how to fix each problem.

**Open source**
- Automatic tests on GitHub for each change, on several Ubuntu versions.
- CONTRIBUTING, SECURITY, a changelog, issue forms, and a few easy first tasks.
- A short video near the top of the README, and an online demo made from a saved recording. People can try it without installing.
- An easy way to install the engine, not only the extension.
- Red and orange look the same to some people. Always add a sign and a word (the templates do this).

**Order of work**
- Part 9 publishes 0.1 after Phase 3, but the README, video and name check are in Phase 8. Move those before 0.1.
- The speed test with friends (part 11) should be a real step after Phase 2, because it can stop the project.

### Rivals

The star numbers in the plan are still right. One correction: finding where a value was born is **not** new. CodeTracer's README describes it, and its extension lists "Find the origin of any value". Its extension can still record only Ruby inside VS Code, and its README says C and C++ support is being developed.

Microsoft's [DebugMCP](https://github.com/microsoft/DebugMCP) (599 stars) is missing from the table. It lets an AI use the VS Code debugger, so it competes with Phase 6.

What we can honestly say: **"Give the failing input to a normal C program and get the bug card. No recording, no breakpoints, free."** Do not say "first" or "only".

CodeTracer uses the AGPL licence. Do not copy its code into an MIT project.

### Names that look free

I searched npm, PyPI and the VS Code Marketplace. I did not check trademarks or web addresses.

| Name | npm | PyPI | Marketplace search |
|---|---|---|---|
| **BornAt** (`born-at`) | free | free | nothing found |
| BugBorn (`bugborn`) | free | free | nothing found |
| Bug Origin (`bug-origin`) | free | free | nothing found |

I would take **BornAt**. It is short and says what the tool does.

### Downloads and stars

Nobody can promise these. What helps most is a tool that is right, installs in one minute, and has a clear 15-second video. For a resume, the measured results (bugs found, time, honest limits) are strong even with few stars.
