# Safety

- This tool **builds and starts real programs**. Use it only with code that you trust.
- Commands from a `journey.json` are shown first. They run only after you say yes.
- Everything stays on your computer. The tool never opens a connection to the internet. The browser page is served only to your own computer, with a secret key in its address.
- **A recording can hold secrets**, because it holds the values of your program. Recordings are saved in the folder `.journey` inside your project. Only your own user can read them, and git ignores them. `cj forget` deletes them. Do not send a recording to other people.
- Recordings older than 7 days are deleted, only the last 10 are kept, and together they never need more than about 1 GB.
- On the screen, texts in variables with names like `password`, `secret` or `api_key` are hidden. `token` and `key` are common harmless names in C, so they are hidden only if the text looks like a secret. You can add names: `"hide": ["pin"]` in `journey.json`. This hides them on the screen and in the card. The recording file itself still holds the values.
- For Java the tool keeps its own small recorder, compiled for your Java, in `~/.cache/code-journey`. Nothing of your program is in there. You can delete this folder at any time.
- Compare reads an older version from git. It never writes to your git project.

Did you find a security problem? Please do not open a public issue. Use "Report a vulnerability" on the Security page of the GitHub project.
