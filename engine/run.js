'use strict';
// Starts a recorded program once and collects everything about this run in one folder.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { StringDecoder } = require('string_decoder');
const { spawn } = require('child_process');

const MOST_OUTPUT = 4 << 20;                                   // we keep the first 4 MB of what the program prints
const HEADER = 4096, EVENT = 24;
// In MB. A program that asks for more and more memory would make the whole computer slow. So it gets half of the memory, and not more than 70% of what is free now.
function mostMemory() {
  let free = os.freemem();
  try { free = 1024 * /^MemAvailable:\s+(\d+)/m.exec(fs.readFileSync('/proc/meminfo', 'utf8'))[1]; } catch { /* no Linux */ }
  return Math.max(512, Math.floor(Math.min(os.totalmem() / 2, free * 0.7) / 2 ** 20));
}

/** Is the process waiting for a key press? Linux tells us which system call it is in: "0 0x0" is read(standard input). */
function waitsForInput(pid, reads) {
  const doing = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } }, first = doing(`/proc/${pid}/syscall`);
  if (/^0 0x0 /.test(first)) return true;
  if (!reads || !fs.existsSync(reads)) return false;           // the recorder makes this file when the program reads from the keyboard for the first time
  if (/^(232|281|22) (0x\w+ ){3}0x(ffffffff){1,2}\b/.test(first)) return true;       // Node.js sleeps without an end
  try { return fs.readdirSync(`/proc/${pid}/task`).some(t => /^0 0x0 /.test(doing(`/proc/${pid}/task/${t}/syscall`))); } catch { return false; }       // in Java, main() runs in another thread than the first one
}

/** In MB */
function usedMemory(pid) {
  try { return Number(fs.readFileSync(`/proc/${pid}/statm`, 'utf8').split(' ')[1]) * 4096 / 2 ** 20; } catch { return 0; }
}

/** The program can start other processes. We know them by their environment: it names the file of this run. */
function family(recording) {
  const out = [], mark = Buffer.from(`CJ_FILE=${recording}\0`);
  for (const p of fs.readdirSync('/proc')) if (/^\d+$/.test(p)) try { if (fs.readFileSync(`/proc/${p}/environ`).includes(mark)) out.push(Number(p)); } catch { /* it is not ours, or it is gone */ }
  return out;
}

/**
 * @param {object} o
 * @param {string} o.program   the program that was built with cj-cc
 * @param {string[]} [o.args]
 * @param {string} o.folder    a new folder for the files of this run
 * @param {string} [o.cwd]     where the program runs
 * @param {string} [o.name]    how the user calls the program, for example ./bill
 * @param {string|Buffer} [o.input]   what the program gets on its standard input
 * @param {boolean} [o.terminal]      connect the program directly to our own terminal
 * @param {NodeJS.ReadableStream} [o.stream]   or send it this stream, for example our own standard input
 * @param {number} [o.seconds]        stop after this time
 * @param {number} [o.events]         how many events to keep
 * @param {number} [o.memory]         stop if the program uses more than so many MB
 * @param {boolean} [o.gentle]        no signal: the recorder sees the file "stop" by itself and ends the program (Java dies at once from a signal)
 * @param {boolean} [o.watch]         look at its memory from outside (a program in C watches itself)
 * @param {boolean} [o.first]         keep the beginning of the run, not the end
 * @param {object} [o.env]
 * @param {(text: string, isError: boolean) => void} [o.onOutput]
 * @param {(stop: () => void) => void} [o.onStart]   gives you a function that stops the program
 */
function run(o) {
  const folder = path.resolve(o.folder), recording = path.join(folder, 'run.rec'), report = path.join(folder, 'report');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const mark = report.includes("'") ? '"' : "'", checks = `symbolize=0:log_path=${mark}${report}${mark}:allocator_may_return_null=1:hard_rss_limit_mb=${o.memory || mostMemory()}`;      // in quotes: the folder may have a space in its name
  const env = { ...process.env, ...o.env, CJ_FILE: recording, CJ_EVENTS: String(o.events || 1 << 22), DEBUGINFOD_URLS: '', ASAN_OPTIONS: checks + ':detect_leaks=1', UBSAN_OPTIONS: checks, MSAN_OPTIONS: checks, LSAN_OPTIONS: 'exitcode=0' };
  if (o.first) env.CJ_FIRST = '1'; else delete env.CJ_FIRST;

  return new Promise((resolve, reject) => {
    const started = Date.now(), out = [], err = [];
    let tooMuch = 0, kept = 0, timedOut = false, waiting = false, asleep = 0, busy = 0, stopping = false, byHand = false;
    const typed = [], person = o.terminal || o.stream;
    const child = spawn(o.program, o.args || [], { cwd: o.cwd, env, argv0: o.name || o.program, stdio: [o.terminal ? 'inherit' : 'pipe', 'pipe', 'pipe'] });
    const noise = /^AddressSanitizer:DEADLYSIGNAL\n?/gm;        // the checks say this on their own. It is not from the program
    const collect = (list, isError, letters = new StringDecoder('utf8')) => chunk => {        // one letter can be cut in two pieces
      if (kept < MOST_OUTPUT) { list.push(chunk); kept += chunk.length; }
      if (o.onOutput) o.onOutput(isError ? letters.write(chunk).replace(noise, '') : letters.write(chunk), isError);
    };
    child.stdout.on('data', collect(out, false));
    child.stderr.on('data', collect(err, true));
    if (child.stdin) { child.stdin.on('error', () => {}); if (o.stream) { o.stream.on('data', d => typed.push(d)); o.stream.pipe(child.stdin); } else if (o.input !== undefined) child.stdin.end(o.input); }
    const others = () => { for (const p of family(recording)) if (p !== child.pid) try { process.kill(p, 'SIGKILL'); } catch { /* it is gone */ } };
    const stop = () => { stopping = true; if (o.watch) fs.writeFileSync(path.join(folder, 'stop'), ''); if (!o.gentle) child.kill('SIGABRT'); setTimeout(() => child.kill('SIGKILL'), 3000).unref(); };      // SIGABRT first: then the recorder can save its last table

    if (o.onStart) o.onStart(() => { if (!stopping) { byHand = true; if (asleep) waiting = true; else timedOut = true; stop(); } });

    // The clock only runs while the program works, not while it waits for a person.
    const limit = (o.seconds || 10) * 1000, tick = 50, most = o.memory || (o.watch ? mostMemory() : 0);
    const clock = setInterval(() => {
      if (stopping) return;
      if (o.watch && usedMemory(child.pid) > most) { tooMuch = most; stop(); return; }
      if (waitsForInput(child.pid, o.watch && (person || o.input === undefined) ? path.join(folder, 'run.reads') : '')) { asleep += tick; if (!person && asleep >= 1000) { waiting = true; stop(); } return; }
      asleep = 0; busy += tick;
      if (Math.max(busy, person ? 0 : Date.now() - started) >= limit) { timedOut = true; stop(); }
    }, tick);

    child.on('error', e => { clearInterval(clock); reject(e); });
    // The program is over, but a process that it started can live on and keep the output open. We do not wait for it.
    let left = [];
    child.on('exit', () => {
      clearInterval(clock);
      if (stopping) others();
      setTimeout(() => { left = family(recording); child.stdout.destroy(); child.stderr.destroy(); }, 1000).unref();
    });
    child.on('close', (code, signal) => {
      clearInterval(clock);
      if (o.stream) { o.stream.unpipe(); o.stream.pause(); }
      if (signal === 'SIGINT' && !stopping) { stopping = true; if (asleep) waiting = true; else timedOut = true; }                 // the user pressed Ctrl+C
      const text = l => Buffer.concat(l).toString();
      const result = {
        code: code === null ? 0 : code, signal: signal && !stopping ? signalNumber(signal) : 0, timedOut, tooMuch, waiting, byUser: byHand || signal === 'SIGINT', left, input: o.stream ? Buffer.concat(typed) : o.input, seconds: (Date.now() - started) / 1000,
        stdout: text(out), stderr: text(err).replace(noise, ''), report: readReport(report, child.pid), recording: fs.existsSync(recording) ? recording : null,
      };
      if (result.recording) shorten(recording);
      resolve(result);
    });
  });
}
const signalNumber = name => require('os').constants.signals[name] || 0;

function readReport(prefix, pid) { try { return fs.readFileSync(`${prefix}.${pid}`, 'utf8'); } catch { return ''; } }

// The file was made for the biggest possible recording. Cut off the part that was never used.
function shorten(file) {
  const fd = fs.openSync(file, 'r+'), b = Buffer.alloc(24);
  try {
    fs.readSync(fd, b, 0, 24, 0);
    const capacity = Number(b.readBigUInt64LE(8)), used = Number(b.readBigUInt64LE(16));
    if (used < capacity) fs.ftruncateSync(fd, HEADER + used * EVENT);
  } finally { fs.closeSync(fd); }
}

module.exports = { run, waitsForInput, family };
