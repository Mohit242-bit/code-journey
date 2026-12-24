#!/usr/bin/env node
'use strict';
// The command "cj".
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { BuildError, upwards } = require('../engine/build');
const { follow, savedRuns } = require('../engine/session');
const { targetOf } = require('../engine/tape/languages');
const { printCard, c } = require('./print');

const HELP = `
  ${c.bold('cj')} shows how your program runs, and where a bad value came from. For C, C++, Python, JavaScript and Java.

  cj run ./bill butter            build, run once, show the card
  cj run bill.c butter            the same, straight from the source file
  cj run a.c b.c -lcurl -- butter      more than one file, and options for the compiler
  cj run main.py butter           Python. The same: cj run python3 main.py butter
  cj run python3 -m shop butter   a module of Python
  cj run main.js butter           JavaScript (Node.js). The same: cj run node main.js butter
  cj run main.ts butter           TypeScript (needs Node.js 22.18 or newer)
  cj run Main.java butter         Java. The same: cj run java Main.java butter
  cj run test_shop.py             a file with tests: I show the first red test. Also: cj run python3 -m pytest -k total,
                                  cj run python3 -m unittest tests.test_shop,  cj run node --test shop.test.js
  cj run                          do the last run again
  cj open                         show the last run in the browser, step by step
  cj why                          the last run went wrong: find the line together, question by question
  cj why "Total: 9"               this text of the output is wrong. Why?
  cj why main.py:12               line 12 did not run. Why?      (why: Python, JavaScript and Java)
  cj why --end                    something is missing at the end of the output. Why?
  cj compare --good bread --bad butter ./bill      one input works, the other does not
  cj compare ./bill butter                         my code now, and my last commit in git
  cj compare --before HEAD~3 ./bill butter         my code now, and an older commit
  cj compare --run 1                               the last saved run, and a new one
  cj doctor                       is everything here that the tool needs?
  cj forget                       delete all saved recordings of this project

  Options of cj run (before the program):
    --expect TEXT    what the program should print
    --input FILE     send this file to the program
    --seconds N      stop after N seconds (normally 10)
    --deep           always check for values that were never set (runs the program a second time)
    --once           never run the program a second time
    --events N       how many events to keep (normally 4 million, about 100 MB)
    --brief          only the card, without the explanation
    --json           print the card as JSON
    --yes            allow the commands in journey.json without asking
`;

// Options come before the program. Everything after the program belongs to the program.
function options(words, known) {
  const o = {};
  let i = 0;
  for (; i < words.length && words[i].startsWith('--') && words[i] !== '--'; i++) {
    const [name, given] = words[i].slice(2).split(/=(.*)/s);
    if (name === 'help') { console.log(HELP); process.exit(0); }
    if (!(name in known)) throw new BuildError(`I do not know the option --${name}. See: cj help`);
    if (!known[name]) o[name] = true;
    else { o[name] = given !== undefined ? given : words[++i]; if (o[name] === undefined) throw new BuildError(`--${name} needs a value`); }
  }
  const rest = words.slice(i);
  return Object.assign(o, targetOf(rest));                     // "cj run python3 main.py 5" is the same as "cj run main.py 5"
}

function ask(question) {
  if (!process.stdin.isTTY) return Promise.resolve(false);
  return new Promise(ok => { const r = readline.createInterface({ input: process.stdin, output: process.stdout }); r.question(question, a => { r.close(); ok(/^(y|yes)$/i.test(a.trim())); }); });
}
async function allow(commands, file) {
  console.log(`\n  ${path.relative(process.cwd(), file)} wants to run these commands:\n`);
  for (const x of commands) console.log('    ' + x);
  return ask('\n  Allow this for this project? [y/N] ');
}

const projectWithRuns = () => upwards(process.cwd(), d => (savedRuns(d).length ? d : null));

async function doRun(words) {
  const o = options(words, { expect: 1, input: 1, seconds: 1, events: 1, deep: 0, once: 0, brief: 0, json: 0, yes: 0 });
  let again = null;
  if (!o.targets.length && !fs.existsSync('journey.json')) {
    const root = projectWithRuns();
    if (!root) throw new BuildError('Which program? For example: cj run ./bill butter');
    again = JSON.parse(fs.readFileSync(path.join(savedRuns(root)[0], 'run.json'), 'utf8'));
    if (!o.json) console.log(c.dim(`  Again: ${[again.name, ...again.args].join(' ')}`));
  }
  const say = o.json ? () => {} : x => { if (process.stderr.isTTY) process.stderr.write(`\r\x1b[K${x ? c.dim('  ' + x + ' …') : ''}`); };
  const names = { build: 'building', run: '', tests: 'running the tests at normal speed', read: 'reading the recording', 'second check': 'checking for values that were never set' };
  const seconds = o.seconds === undefined ? undefined : Number(o.seconds);
  if (seconds !== undefined && !(seconds > 0)) throw new BuildError('--seconds needs a number, for example --seconds 60');
  const events = o.events === undefined ? undefined : Number(o.events);
  if (events !== undefined && !(events >= 1000 && events <= 2 ** 26)) throw new BuildError('--events needs a number from 1000 to 67108864, for example --events 16000000');
  // Ctrl+C stops the program. We stay and show what happened
  let stop = null;
  const terminal = o.input === undefined && process.stdin.isTTY;
  process.on('SIGINT', () => { if (stop && !terminal) stop(); });
  // "cj run ... | head": the reader is gone, so nobody sees what we print
  process.stdout.on('error', e => { if (e.code !== 'EPIPE') throw e; if (stop) stop(); process.exit(0); });
  const r = await follow({
    targets: again ? again.targets : o.targets, args: again ? again.args : o.args, cwd: again ? again.cwd : process.cwd(), expected: o.expect !== undefined ? o.expect : again ? again.expected : undefined,
    input: o.input !== undefined ? fs.readFileSync(o.input) : undefined, terminal, onStart: f => { stop = f; }, stream: o.input === undefined && !process.stdin.isTTY ? process.stdin : undefined,
    seconds, events, deep: o.deep ? true : o.once ? false : undefined, allow: o.yes ? async () => true : allow,
    onState: s => say(names[s]), onOutput: o.json ? undefined : (t, isError) => (isError ? process.stderr : process.stdout).write(t),
  });
  say('');
  if (o.json) console.log(JSON.stringify(r.card, null, 2)); else printCard(r.card, { cwd: process.cwd(), journey: r.journey, output: r.output, brief: o.brief });
  return r.card.status === 'ok' ? 0 : 1;
}

async function forget(words) {
  const root = projectWithRuns() || upwards(process.cwd(), d => (fs.existsSync(path.join(d, '.journey')) ? d : null));
  if (!root) { console.log('  There are no saved recordings here.'); return 0; }
  const runs = savedRuns(root);
  if (!words.includes('--yes') && process.stdin.isTTY && !(await ask(`  Delete ${runs.length} saved runs in ${path.join(root, '.journey')}? [y/N] `))) return 0;
  fs.rmSync(path.join(root, '.journey'), { recursive: true, force: true });
  console.log(`  Deleted ${runs.length} saved ${runs.length === 1 ? 'run' : 'runs'}.`);
  return 0;
}

async function main([command, ...words]) {
  switch (command) {
    case 'run': return doRun(words);
    case 'open': return require('./open').open(words, projectWithRuns());
    case 'why': return require('./why').why(words, projectWithRuns());
    case 'compare': return require('./compare').compare(options(words, { good: 1, bad: 1, 'good-input': 1, 'bad-input': 1, input: 1, before: 1, run: 1, seconds: 1, json: 0, yes: 0 }), allow, projectWithRuns());
    case 'doctor': return require('./doctor').doctor();
    case 'forget': return forget(words);
    case '--version': case 'version': console.log(require('../package.json').version); return 0;
    default:
      if (command && (/^[^-].*\.\w+$/.test(command) || (!command.startsWith('-') && fs.existsSync(command)))) return doRun([command, ...words]);      // "cj bill.c" without "run"
      if (command && !/^(help|--help|-h)$/.test(command)) console.error(`\n  ${c.red(`I do not know "${command}".`)}`);
      console.log(HELP);
      return command && !/^(help|--help|-h)$/.test(command) ? 1 : 0;
  }
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; if (process.stdin.unref) process.stdin.unref(); }, e => {
  if (e instanceof BuildError) { console.error(`\n  ${c.red(e.message)}${e.output ? '\n\n' + e.output.trim().split('\n').slice(-20).map(l => '  ' + l).join('\n') : ''}\n`); process.exitCode = 1; } else if (e.code === 'ENOENT' && e.path) { console.error(`\n  ${c.red(`There is no file ${e.path}`)}\n`); process.exitCode = 1; } else { console.error(e); process.exitCode = 2; }
});
