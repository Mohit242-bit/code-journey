# Safety

- This tool **builds and starts real programs**. Use it only with code that you trust.
- Commands from a `journey.json` are shown first. They run only after you say yes.
- Everything stays on your computer. The tool never opens a connection to the internet. The browser page is served only to your own computer, with a secret key in its address.
- **A recording can hold secrets**, because it holds the values of your program. Recordings are saved in the folder `.journey` inside your project. Only your own user can read them, and git ignores them. `cj forget` deletes them. Do not send a recording to other people.
- On the screen, texts in variables with names like `password`, `token` or `secret` are hidden.

Did you find a security problem? Please do not open a public issue. Use "Report a vulnerability" on the Security page of the GitHub project.
