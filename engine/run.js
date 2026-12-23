'use strict';
// Starts a recorded program once and collects everything about this run in one folder.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const MOST_OUTPUT = 4 << 20;                                   // we keep the first 4 MB of what the program prints
const HEADER = 4096, EVENT = 24;

/** Is the process waiting for a key press? Linux tells us which system call it is in: "0 0x0" is read(standard input). */
function waitsForInput(pid) {
  try { return /^0 0x0 /.test(fs.readFileSync(`/proc/${pid}/syscall`, 'utf8')); } catch { return false; }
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
 * @param {boolean} [o.first]         keep the beginning of the run, not the end
 * @param {object} [o.env]
 * @param {(text: string, isError: boolean) => void} [o.onOutput]
 * @param {(stop: () => void) => void} [o.onStart]   gives you a function that stops the program
 */
function run(o) {
  const folder = path.resolve(o.folder), recording = path.join(folder, 'run.rec'), report = path.join(folder, 'report');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const mark = report.includes("'") ? '"' : "'", checks = `symbolize=0:log_path=${mark}${report}${mark}:allocator_may_return_null=1`;      // in quotes: the folder may have a space in its name
  const env = { ...process.env, ...o.env, CJ_FILE: recording, CJ_EVENTS: String(o.events || 1 << 22), DEBUGINFOD_URLS: '', ASAN_OPTIONS: checks + ':detect_leaks=1', UBSAN_OPTIONS: checks, MSAN_OPTIONS: checks, LSAN_OPTIONS: 'exitcode=0' };
  if (o.first) env.CJ_FIRST = '1'; else delete env.CJ_FIRST;

  return new Promise((resolve, reject) => {
    const started = Date.now(), out = [], err = [];
    let kept = 0, timedOut = false, waiting = false, asleep = 0, busy = 0, stopping = false, byHand = false;
    const typed = [], person = o.terminal || o.stream;
    const child = spawn(o.program, o.args || [], { cwd: o.cwd, env, argv0: o.name || o.program, stdio: [o.terminal ? 'inherit' : 'pipe', 'pipe', 'pipe'] });
    const collect = (list, isError) => chunk => {
      if (kept < MOST_OUTPUT) { list.push(chunk); kept += chunk.length; }
      if (o.onOutput) o.onOutput(chunk.toString(), isError);
    };
    child.stdout.on('data', collect(out, false));
    child.stderr.on('data', collect(err, true));
    if (child.stdin) { child.stdin.on('error', () => {}); if (o.stream) { o.stream.on('data', d => typed.push(d)); o.stream.pipe(child.stdin); } else if (o.input !== undefined) child.stdin.end(o.input); }
    const stop = () => { stopping = true; child.kill('SIGABRT'); setTimeout(() => child.kill('SIGKILL'), 3000).unref(); };      // SIGABRT first: then the recorder can save its last table

    if (o.onStart) o.onStart(() => { if (!stopping) { byHand = true; if (asleep) waiting = true; else timedOut = true; stop(); } });

    // The clock only runs while the program works, not while it waits for a person.
    const limit = (o.seconds || 10) * 1000, tick = 50;
    const clock = setInterval(() => {
      if (stopping) return;
      if (waitsForInput(child.pid)) { asleep += tick; if (!person && asleep >= 1000) { waiting = true; stop(); } return; }
      asleep = 0; busy += tick;
      if (Math.max(busy, person ? 0 : Date.now() - started) >= limit) { timedOut = true; stop(); }
    }, tick);

    child.on('error', e => { clearInterval(clock); reject(e); });
    child.on('close', (code, signal) => {
      clearInterval(clock);
      if (o.stream) { o.stream.unpipe(); o.stream.pause(); }
      if (signal === 'SIGINT' && !stopping) { stopping = true; if (asleep) waiting = true; else timedOut = true; }                 // the user pressed Ctrl+C
      const text = l => Buffer.concat(l).toString();
      const result = {
        code: code === null ? 0 : code, signal: signal && !stopping ? signalNumber(signal) : 0, timedOut, waiting, byUser: byHand || signal === 'SIGINT', input: o.stream ? Buffer.concat(typed) : o.input, seconds: (Date.now() - started) / 1000,
        stdout: text(out), stderr: text(err), report: readReport(report, child.pid), recording: fs.existsSync(recording) ? recording : null,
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

module.exports = { run, waitsForInput };
