'use strict';
// Makes simple sentences and buttons out of a question of why.js. The terminal, the browser and VS Code show the same ones.
const cut = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
const at = (q, x) => (x.file === undefined || x.file === q.file ? `line ${x.line}` : `${x.file} line ${x.line}`);
const big = t => t.charAt(0).toUpperCase() + t.slice(1);
const checkText = c => (c.filled ? `${c.text}   (${c.filled})` : c.text);

/** @returns {{ title: string, place: any, notes: string[], groups: {title: string, more?: boolean, list: {answer: string, text: string, value?: string, note?: string, place?: any}[]}[], done: boolean, lost: boolean, asked: number }} */
function talk(q) {
  const place = q.line ? { step: q.step === undefined ? -1 : q.step, file: q.file, line: q.line, text: q.text || '' } : null, out = { title: '', place, notes: [], groups: [], way: (q.way || []).filter(w => !w.more), done: false, lost: false, asked: q.asked || 0 };
  const group = (title, list, more) => { if (list.length) out.groups.push({ title, list, more: !!more }); };
  const { missing } = q;
  if (missing) out.missing = missing;
  if (missing && q.cut) out.notes.push('This run was long. I only have its last part, and this is what I see there.');
  if (q.between) {
    out.done = true; out.title = 'Then the missing text belongs between these lines';
    out.notes.push(q.next ? `After this line and before ${at(q, q.next)} no check gave a wrong answer. So the program has no line here that writes the missing text.` : 'After this line no check gave a wrong answer. So the program has no line here that writes the missing text.');
    return out;
  }
  if (q.noCheck) { out.done = true; out.title = 'This line always runs'; out.notes.push(q.main ? 'No check stands around it, and it is in main().' : 'No check stands around it and it is not in a function.'); out.notes.push('Go back one question: perhaps a value is wrong.'); return out; }
  if (q.gap) {
    out.title = q.next ? `What is missing before ${at(q, q.next)}?` : 'What is missing at the end?';
    out.notes.push(`${q.first ? 'The program begins here' : 'This line wrote the last text before it'}. ${q.checks.length ? 'After that, the program asked these checks.' : 'After that, the program asked no check that I can see.'}`);
    group('This text was empty. Is that wrong?', (q.used || []).map((u, i) => ({ answer: `u${i}`, text: u.name, value: u.value })));
    const l = q.checks.map((c, i) => ({ answer: `c${i}`, text: c.loop ? c.then.text : checkText(c), value: c.loop ? (c.rounds === 1 ? '1 round' : `${c.rounds} rounds`) : c.yes ? 'yes' : 'no', note: at(q, c) + (c.times > 1 ? `, ${c.times} times, this is the last one` : '') })), near = l.slice(-10);
    group('Is one of these answers wrong?', near); group('Checks before them', l.slice(0, -10), true);
    group('', [{ answer: 'none', text: 'No. All of these are right' }]);
    return out;
  }
  if (q.found) {
    out.done = true; out.title = 'This line is wrong';
    out.notes.push(q.was && q.was.check ? (q.was.check.loop ? 'You said that the values are right. Then this loop does not do what it should.' : `You said that the values are right. Then this check should not say ${q.was.check.yes ? 'yes' : 'no'}.`) : 'You said that everything that went into this line is right. Then the mistake is here.');
    return out;
  }
  if (q.nothing) { out.done = true; out.title = `Line ${missing.line} has nothing to run`; out.notes.push('It is empty, a comment, or only a part of another line.'); return out; }
  if (q.lost) { out.lost = true; out.title = 'I lost the trail here'; out.notes.push(q.cut ? 'This happened before the part of the run that I kept.' : 'This came from a place that I cannot see, for example from inside a library.'); return out; }
  if (q.never !== undefined) {
    out.title = `Line ${missing.line} did not run, because nobody called ${q.never || 'this function'}()`;
    if (!q.places.length) out.notes.push('I found no line that calls it by its name.');
    group('These lines call it. Which one should have run?', q.places.map((x, i) => ({ answer: `g${i}`, text: x.text, note: `${x.file} line ${x.line}${x.ran ? ', this line ran' : ', did not run'}` })));
    return out;
  }
  if (q.noError) { out.title = `Line ${missing.line} did not run, because no error came`; out.notes.push('It only runs when a line in the try part fails. The last line of it was:'); out.done = true; return out; }

  const round = (q.loops || []).filter(l => l.round && l.line !== q.line)[0];
  if (missing) {
    if (q.left) out.title = `Line ${missing.line} did not run. ${q.how === 'error' ? 'An error came before' : q.how === 'stopped' ? 'The program ended before' : 'The program left before'}, in line ${q.line}`;
    else out.title = q.check && q.check.loop ? `Line ${missing.line} did not run, because the loop had nothing to go through` : `Line ${missing.line} did not run, because this check said ${q.check && q.check.yes ? 'yes' : 'no'}`;
    if (q.times > 1) out.notes.push(`It said ${q.check.yes ? 'yes' : 'no'} ${q.times} times${q.always ? `, and never ${q.check.yes ? 'no' : 'yes'}` : ''}. This is the last time.`);
    if (q.error) out.notes.push(q.error);
  } else if (q.check) out.title = q.check.loop ? (q.check.rounds ? `This loop went through ${q.check.rounds === 1 ? '1 thing' : `${q.check.rounds} things`}` : 'This loop had nothing to go through') : `This check said ${q.check.yes ? 'yes' : 'no'}`;
  else if (q.calls) out.title = `This line called ${q.calls}()`;
  else if (q.here) out.title = 'Why did the program come to this line?';
  else if (q.placed) out.title = `${q.lib}() made this order`;
  else if (q.ran) out.title = q.ran === 1 ? 'This line ran, one time' : `This line ran, ${q.ran} times. This is the last time`;
  else if (q.unset) out.title = `${q.name || 'This memory'} never got a value`;
  else if (q.start) out.title = `${q.name} has this value from the start: ${cut(q.value, 90)}`;
  else if (q.memory) out.title = q.memory === 'the memory' ? 'This line made the memory' : `This line made room for ${q.memory}`;
  else if (q.printed) out.title = `This line printed ${q.printed}`;
  else if (q.given && q.value) out.title = `${cut(`${q.name ? q.name + ' = ' : ''}${q.value}`, 90)} was given here by ${q.lib ? `${q.lib}()` : 'a library'}`;
  else if (q.value) out.title = `This line made ${cut(q.name && q.name !== 'return' && q.name[0] !== '[' ? `${q.name} = ${q.value}` : q.value, 110)}`;
  else if (q.made) out.title = `This line made ${cut(q.made, 110)}`;
  else out.title = q.stopped ? `It stopped here: ${cut(q.stopped, 150)}` : 'This line was the last one';
  if (q.begin) out.notes.push(`The check ${q.begin.check} was not true. We begin at ${q.begin.name} = ${q.begin.value}.`);
  if (q.check && q.check.filled) out.notes.push(`With the values: ${q.check.filled}`);
  if (q.why && !q.unset) out.notes.push(big(q.why) + '.');
  if (q.unset) out.notes.push('It holds what was in the memory before.');
  if (q.endless) out.notes.push('This loop never ends.');
  if (round) out.notes.push(`Round ${round.round} of the loop in line ${round.line}.`);

  const used = (q.used || []).map((u, i) => ({ answer: `u${i}`, text: u.name, value: u.value })), many = 8;
  group('This line gave the memory back. Is it wrong?', (q.freed || []).map(f => ({ answer: `w${f.step}`, text: f.text, note: at(q, f) })));
  group('This line made the memory. Is it too small?', (q.room || []).map((f, i) => ({ answer: `r${i}`, text: f.text, value: f.value, note: at(q, f) })));
  if (q.placed) { group('Is the thing itself wrong?', used.slice(0, 1)); group('Or is one of these comparisons wrong? They made the order.', used.slice(1, 1 + 40)); } else {
    const title = q.calls ? 'Is one of these values wrong? They decide what is called.' : 'Is one of these wrong?';
    group(title, used.slice(0, many)); group('More values of this line', used.slice(many, 60), true);
  }
  group('Or did the program take the wrong one? These led to the value.', (q.leads || []).map((u, i) => ({ answer: `l${i}`, text: u.name, value: u.value })));
  group('Nobody set this place. Other places were set here. Should one of them be this place?', (q.others || []).map(f => ({ answer: `w${f.step}`, text: f.text, value: f.value, note: at(q, f) })));
  group(`These lines changed ${q.made}. Is one of them wrong?`, (q.touched || []).map(f => ({ answer: `w${f.step}`, text: f.text, note: at(q, f) })));
  group('These comparisons made the order. Is one of them wrong?', (q.order || []).slice(-8).map((u, i, l) => ({ answer: `o${q.order.length - l.length + i}`, text: u.name, value: u.value })));
  group('Is one of these parts wrong?', (q.things || []).slice(0, 12).map((u, i) => ({ answer: `e${i}`, text: u.name, value: u.value })));
  group('More parts', (q.things || []).slice(12).map((u, i) => ({ answer: `e${i + 12}`, text: u.name, value: u.value })), true);
  if (q.here) {
    group(q.checks.length > 1 ? 'It ran because these checks said this. Is one of them wrong?' : 'It ran because of this check. Is the check wrong?', q.checks.map((c, i) => ({ answer: `c${i}`, text: checkText(c), value: c.yes ? 'yes' : 'no', note: at(q, c) })));
    const l = (q.skipped || []).map((c, i) => ({ answer: `s${i}`, text: c.then ? c.then.text : '', value: '', note: `${at(q, c.then || c)}${c.round ? `, round ${c.round}` : ''}. Its check said ${c.yes ? 'yes' : 'no'}: ${checkText(c)}` }));
    group('These lines could have left before. Should one of them?', l.slice(0, 5)); group('More lines that could have left before', l.slice(5), true);
  } else {
    group('Things that were left out. Should one of them be in the list?', (q.skipped || []).map((c, i) => ({ c, answer: `s${i}` })).filter(x => x.c.comp).map(({ c, answer }) => ({ answer, text: c.filled || c.text, value: 'no', note: at(q, c) })));
    group('This did not happen. Should it?', (q.skipped || []).map((c, i) => (c.comp ? null : c.ends ? { answer: `s${i}`, text: `one more round of: ${c.then.text}`, value: '', note: `The loop ended because ${at(q, c)} said ${c.yes ? 'yes' : 'no'}: ${checkText(c)}` } : { answer: `s${i}`, text: c.then ? c.then.text : c.text, value: '', note: c.loop ? `${at(q, c.then || c)}. The loop in ${at(q, c)} had nothing to go through` : `${c.then ? at(q, c.then) : ''}. The check in ${at(q, c)} said ${c.yes ? 'yes' : 'no'}: ${checkText(c)}` })).filter(Boolean));
    group('It is in the list because this check said yes. Is the check wrong?', q.checks.map((c, i) => ({ c, answer: `c${i}` })).filter(x => x.c.comp).map(({ c, answer }) => ({ answer, text: checkText(c), value: 'yes', note: at(q, c) })));
  }
  const way = out.way.filter(w => w.step !== q.step), came = () => group(`The value came through these lines. ${q.asks ? 'Is one of them wrong?' : 'Should one of them not run?'}`, way.slice(-6).reverse().map(w => ({ answer: `w${w.step}`, text: w.text, value: w.value, note: `${w.file === q.file ? '' : w.file + ' '}line ${w.line}` })), true);

  const last = [];
  if (q.here) { if (!q.left && !q.placed) last.push({ answer: 'line', text: q.calls ? `No. This line should not call ${q.calls}()` : 'No. The mistake is in this line' }); if (q.caller) last.push({ answer: 'call', text: q.left ? `${q.fn || 'The function'}() should not be called like this` : `No. ${q.caller.fn}() should not be called here`, note: `${at(q, q.caller)}: ${q.caller.text}` }); } else {
    last.push({ answer: 'line', text: q.check ? (q.check.loop ? 'All of this is right. The loop is wrong' : `The values are right. The check should say ${q.check.yes ? 'no' : 'yes'}`) : q.placed ? 'All of this is right. This line is wrong' : used.length || (q.things || []).length ? 'All of this is right. This line is wrong' : 'This line is wrong' });
    if (!q.fixed) last.push({ answer: 'way', text: q.check ? 'The program should not come to this check now' : 'This line should not run now' });
    if (q.miss) last.push({ answer: 'miss', text: 'The text is right, but something is missing before it' });
  }
  group('', last);
  came();
  return out;
}
module.exports = { talk };
