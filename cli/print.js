'use strict';
// Draws the card in the terminal.
const path = require('path');

const colour = (process.stdout.isTTY && !process.env.NO_COLOR) || process.env.FORCE_COLOR;
const paint = n => t => (colour ? `\x1b[${n}m${t}\x1b[0m` : t);
const c = { bold: paint(1), dim: paint(2), red: paint(31), green: paint(32), yellow: paint(33), blue: paint(36) };

const TITLES = {
  crash: 'CRASH', stopped_itself: 'STOPPED ITSELF', wrong_output: 'WRONG RESULT', never_ends: 'NEVER ENDS', not_finished: 'DID NOT END', too_slow: 'TOO SLOW', waits_for_input: 'WAITS FOR INPUT',
  test_failed: 'A TEST FAILED', used_before_set: 'USED BEFORE IT WAS SET', not_there: 'NOT THERE', too_big: 'NUMBER OUT OF RANGE', still_waits: 'STILL WAITING', too_much_memory: 'TOO MUCH MEMORY', build_failed: 'BUILD FAILED', ok: 'NO ERROR',
};

// Texts from the program can hold control characters. Never let them reach the terminal.
const clean = t => String(t).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '?').replace(/\t/g, '  ');
const cut = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

/** @param {object} card  @param {{cwd: string, journey: any, output?: string}} more */
function printCard(card, { cwd, journey, output, brief }) {
  const out = [''], at = p => where(cwd, p), width = Math.max(60, Math.min(process.stdout.columns || 100, 140));
  const title = card.status === 'ok' ? c.green(c.bold(TITLES.ok)) : c.red(c.bold(TITLES[card.status]));
  const loops = card.status === 'never_ends' || card.status === 'not_finished' || card.status === 'still_waits';
  if (card.status === 'ok') {
    const own = journey.calls.filter(x => x.own).length;
    out.push(`  ${title}   ${number(journey.steps.length)} steps, ${number(own)} ${own === 1 ? 'call' : 'calls'}, ${number(journey.loops.length)} ${journey.loops.length === 1 ? 'loop' : 'loops'}`);
  } else {
    out.push(`  ${title}   ${clean(card.why)}`);
    if (card.also) out.push(c.dim(`  It also ${clean(card.also)}`));
    if (card.stopped) out.push('', `  ${c.blue(at(card.stopped))}   ${cut(clean(card.stopped.text), width - 30)}`);
    for (const b of card.bad) out.push(`      ${clean(b.name)} = ${c.red(clean(b.value))}${b.note ? c.dim('  ' + b.note) : ''}`);
    if (card.status === 'used_before_set' && card.sure === false) out.push(c.yellow('  The second check could not run, so this is not certain.'));
    if (card.chain.length) {
      out.push('', `  ${c.bold(card.status === 'never_ends' ? 'These lines run again and again' : card.status === 'still_waits' ? 'Who waits where' : 'How it got there')}${card.born && !loops ? c.dim('   (★ look here first)') : ''}`);
      const places = card.chain.map(at), wide = Math.min(34, Math.max(...places.map(p => p.length))), code = Math.min(48, Math.max(...card.chain.map(x => clean(x.text).length)));
      card.chain.forEach((x, i) => {
        const star = card.born && x.file === card.born.file && x.line === card.born.line && !loops;
        out.push(`  ${star ? c.yellow('★') : ' '} ${c.blue(places[i].padEnd(wide))}  ${cut(clean(x.text), code).padEnd(code)}  ${card.status === 'never_ends' ? '' : c.dim(clean(x.why))}`);
      });
    }
    if (card.status !== 'never_ends' && (card.more || []).length) {
      out.push('', `  ${c.bold('Further back')}${c.dim('   (these lines had an influence)')}`);
      const list = card.more.slice(0, 6), wide = Math.min(34, Math.max(...list.map(x => at(x).length)));
      for (const x of list) out.push(`    ${c.blue(at(x).padEnd(wide))}  ${cut(clean(x.text), 48).padEnd(48)}  ${c.dim(clean(x.why || ''))}`);
      if (card.more.length > 6) out.push(c.dim(`    and ${card.more.length - 6} more: cj open`));
    }
    if (card.trail === 'lost') out.push('', c.yellow('  I lost the trail here. I do not know where this value came from.'), ...(card.chain.length > 2 ? [] : [c.dim('  Compare can help: cj compare --good <input that works> --bad <this input> <program>')]));
    if (card.status === 'build_failed' && output) out.push('', ...clean(output).split('\n').slice(0, 25).map(l => c.dim('  ' + l)));
  }
  // In simple words, for people who see this for the first time
  if (card.help && !brief) { out.push('', `  ${c.bold('What this means')}`, ...fold(clean(card.help.means), width - 4)); if (card.help.check) out.push(...fold(clean(card.help.check), width - 4).map(l => c.dim(l))); }
  for (const w of card.warnings || []) out.push(c.dim(`  The compiler warns  ${at(w)}  `) + clean(w.text));
  for (const t of card.says || []) out.push(...fold(clean(t), width - 10).map((l, i) => c.dim(`  ${i ? '    ' : 'Note'}${l.replace(/^ */, '  ')}`)));
  for (const n of card.notes.slice(0, 3)) out.push(c.dim(`  Note  ${at(n)}  ${clean(n.text)}`));
  for (const a of card.added || []) out.push(c.dim(`  Note  I also built ${clean(a.file)}, because ${clean(a.name)} is written there`));
  if (card.left) out.push(c.dim(`  Note  the program is over, but it started ${card.left.length === 1 ? 'a process that still runs' : 'processes that still run'} (${card.left.length === 1 ? 'number' : 'numbers'} ${card.left.join(', ')})`));
  if (card.leaks) out.push(c.dim(`  Note  ${number(card.leaks.bytes)} bytes in ${card.leaks.blocks} ${card.leaks.blocks === 1 ? 'block were' : 'blocks were'} never given back${card.leaks.places.length ? ', for example from ' + at(card.leaks.places[0]) : ''}`));
  if (journey && journey.rec.lost) out.push(c.dim(`  Note  this was a long run. Only the last ${number(journey.steps.length)} steps were kept.`));
  if (card.status !== 'build_failed') out.push('', c.dim('  cj open   shows every step in the browser'), ...(card.before ? [c.dim(`  Did it work in ${card.before.words}? Then this shows the first line that does something else:`), `  ${clean(card.before.command)}`] : []), ...(card.language && /^(wrong_output|test_failed|crash|stopped_itself)$/.test(card.status) ? [c.dim('  cj why    not the right line? Then we find it together, question by question')] : []));
  out.push('');
  console.log(out.join('\n').replace(/[ \t]+$/gm, ''));
}
const fold = (text, wide) => { const out = ['']; for (const w of text.split(' ')) { if (out.at(-1).length + w.length + 1 > wide) out.push(''); out[out.length - 1] += (out.at(-1) ? ' ' : '') + w; } return out.map(l => '  ' + l); };
const number = n => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');

const where = (cwd, p) => `${path.relative(cwd, p.file) || p.file}:${p.line}`;

module.exports = { printCard, c, clean, cut, where };
