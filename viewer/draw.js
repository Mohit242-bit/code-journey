'use strict';
// Draws the parts of the screen from plain data. Nothing here asks the engine or remembers anything.
const strip = t => t.replace(/^→ /, '');

function drawSentence(box, parts) { box.replaceChildren(...parts.map(p => (Array.isArray(p) ? h('span', { class: p[0] === 'code' ? 'mono' : p[0] }, p[1]) : p))); }

// ---------------------------------------------------------------- the data at one step

function drawData(box, data, act) {
  const out = [];
  for (const f of data.frames) {
    if (!f.rows.length && !f.arrays.length && f.waiting) continue;
    out.push(h('div', { class: f.waiting ? 'frame wait' : 'frame' }, h('h3', {}, f.fn ? (f.waiting ? `${f.fn}, waiting` : f.fn) : 'Global variables'),
      f.rows.map(v => h('button', { class: v.isNew ? 'v new' : 'v', title: `${v.type} ${v.name}. Click: who set it?`, on: { click: e => act.who(v, e.currentTarget) } }, h('b', {}, v.name), h('span', { class: v.kind }, v.text))),
      f.arrays.map(a => drawArray(a, act)), !f.rows.length && !f.arrays.length && h('small', { class: 'dim' }, 'no variables yet')));
  }
  if (data.waiting) out.push(h('p', { class: 'dim' }, `and ${plural(data.waiting, 'more waiting call')}`));
  if (data.things.list.length) out.push(h('div', { class: 'frame' }, h('h3', {}, 'In memory'), drawThings(data.things.list, act, box.clientWidth - 28), data.things.more ? h('small', { class: 'dim' }, `and ${number(data.things.more)} more`) : null));
  box.replaceChildren(...out);
}
function drawArray(a, act) {
  const more = a.count - a.from - a.cells.length, title = h('small', {}, `${a.names.join(', ')}  `, h('span', {}, plural(a.count, 'place')));
  if (a.table) {
    return h('div', { class: 'arr' }, title, h('div', { class: 'grid' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, ''), a.table.columns.map(c => h('th', {}, c)), a.table.more ? h('th', {}, `${a.table.more} more`) : null)),
      h('tbody', {}, a.cells.map((c, i) => h('tr', { class: c.marks.length ? 'on' : '' }, h('td', { class: 'dim' }, c.marks.length ? `${c.i} ${c.marks.join(' ')}` : c.i), a.table.rows[i].map((f, k) => h('td', { class: f.isNew ? 'new' : f.kind, on: { click: e => act.who({ name: `${a.names[0]}[${c.i}]${/^\d/.test(a.table.columns[k]) ? `[${k}]` : '.' + a.table.columns[k]}`, addr: f.addr, size: f.size, text: f.text, kind: f.kind }, e.currentTarget) } }, f.kind === 'unset' ? '–' : f.text))))))), more > 0 ? h('small', { class: 'dim' }, `${number(more)} more`) : null);
  }
  return h('div', { class: 'arr' }, title, h('div', { class: 'cells' }, a.from ? h('small', {}, `${number(a.from)} before`) : null, a.cells.map(c => h('button', { class: `cell${c.isNew ? ' new' : ''}${c.marks.length ? ' hot' : ''}`, title: c.kind === 'unset' ? 'not set yet' : c.text, on: { click: e => act.who({ name: `${a.names[0]}[${c.i}]`, addr: c.addr, size: c.size, text: c.text, kind: c.kind }, e.currentTarget) } }, h('b', { class: c.isNew ? '' : c.kind }, c.kind === 'unset' ? '–' : strip(c.text)), h('small', {}, c.i), h('em', {}, c.marks.join(' ')))), more > 0 ? h('small', {}, `${number(more)} more`) : null));
}

// Lists and trees: every thing is a box, every pointer an arrow.
function drawThings(list, act, wide) {
  const by = new Map(list.map(t => [t.id, t])), into = new Set(), place = new Map(), extra = [];
  for (const t of list) for (const l of t.links) if (l.shown && l.to !== t.id) into.add(l.to);
  const twoWays = list.some(t => t.links.some(l => l.to !== t.id && by.get(l.to) && by.get(l.to).links.some(k => k.to === t.id)));       // next and prev: a list, not a tree
  const starts = [...list.filter(t => !into.has(t.id)), ...list.filter(t => t.tags.length), ...list], H = 74, main = [];
  const W = Math.max(92, ...list.map(t => 30 + Math.max(cut(t.title, 18).length * 7.9, Math.min(150, small(t).length * 6.7))));       // so wide that two boxes never touch
  let column = 0, deep = 0;
  const put = first => {                                       // children first, then the parent above the middle of them
    const stack = [{ t: first, y: 0, i: 0, xs: [] }];
    place.set(first.id, { x: 0, y: 0 });
    while (stack.length) {
      const f = stack[stack.length - 1], links = f.t.links, l = links[f.i++];
      if (l) {
        const t = by.get(l.to), pair = links.length === 2 && !twoWays;
        if (t && !place.has(t.id)) { place.set(t.id, { x: 0, y: f.y + 1 }); main.push([f.t.id, t.id, l]); deep = Math.max(deep, f.y + 1); stack.push({ t, y: f.y + 1, i: 0, xs: [], up: f }); } else {
          if (t) extra.push([f.t.id, t.id, l]);
          if (pair && links.some(k => k !== l && k.shown && !(place.has(k.to) && f.i > 1 && !f.xs.length)) && !t) { f.xs.push(column + 0.5); column += 0.55; }        // an empty side of a tree keeps its room
        }
        continue;
      }
      let x;
      if (f.xs.length) x = (Math.min(...f.xs) + Math.max(...f.xs)) / 2; else { x = column + 0.5; column++; }
      place.get(f.t.id).x = x;
      stack.pop();
      if (f.up) f.up.xs.push(x);
    }
    column += 0.3;
  };
  for (const t of starts) if (!place.has(t.id)) put(t);
  const total = Math.max(column - 0.3, 1) * W + (extra.length ? 40 : 0), scale = Math.max(0.62, Math.min(1, wide / total)), left = Math.max(0, (wide / scale - total) / 2), high = (deep + 1) * H - 14, X = id => left + place.get(id).x * W, Y = id => place.get(id).y * H + 10;
  const line = ([a, b, l], back) => { const x1 = X(a), y1 = Y(a) + 44, x2 = X(b), y2 = Y(b) - 3; return h('path', { class: `${back ? 'back' : ''}${l.isNew ? ' new' : ''}`, 'marker-end': 'url(#tip-of-arrow)', d: a === b ? `M${x1 + 26} ${Y(a) + 14} c34 -26 34 34 2 20` : back ? `M${x1 + 30} ${Y(a) + 24} C${x1 + 74} ${Y(a) + 24} ${x2 + 74} ${Y(b) + 16} ${x2 + 34} ${Y(b) + 16}` : `M${x1} ${y1} C${x1} ${y1 + 13} ${x2} ${y2 - 13} ${x2} ${y2}` }); };
  return h('div', { class: 'pic', style: { height: high * scale + 12 + 'px' } }, h('div', { style: { transform: `scale(${scale})`, width: Math.max(total, wide / scale) + 'px', height: high + 'px' } },
    h('svg', {}, h('defs', {}, h('marker', { id: 'tip-of-arrow', viewBox: '0 0 8 8', refX: '6', refY: '4', markerWidth: '7', markerHeight: '7', orient: 'auto' }, h('path', { d: 'M0 0 8 4 0 8z' }))), main.map(m => line(m)), extra.map(m => line(m, true))),
    list.map(t => { const first = t.fields.find(f => f.name === t.main); return h('button', { class: `node${t.isNew || t.fields.some(f => f.isNew) ? ' new' : ''}${t.gone ? ' gone' : ''}`, title: [t.name || t.type, ...t.fields.map(f => `${f.name} = ${f.text}`), ...t.links.map(l => `${l.name} ${l.to > 0 ? '→' : l.to ? 'not set yet' : '= ' + NOTHING}`)].join('\n'), style: { left: X(t.id) + 'px', top: Y(t.id) + 'px' }, on: { click: e => act.thing(t, e.currentTarget) } }, t.tags.length ? h('span', { class: 'tag' }, cut(t.tags.join(', '), 26)) : null, first && first.kind !== 'text' && first.kind !== 'plain' ? h('span', { class: first.kind }, t.title) : cut(t.title, 18), h('small', {}, small(t))); })));
}

// ---------------------------------------------------------------- rounds of a loop

function drawRounds(box, t, round, act) {
  if (!t || (t.total < 2 && !t.columns.length)) return box.replaceChildren();
  const cell = (v, old, first) => (v === true ? h('td', { class: 'yes' }, 'yes') : v === false ? h('td', { class: 'no' }, 'no') : h('td', { class: v !== undefined && !first && v !== old ? 'new' : '' }, v === undefined ? '' : cut(String(v), 60)));
  const before = t.from ? h('tr', { class: 'end', on: { click: () => act.rounds(Math.max(0, t.from - 40)) } }, h('td', { colspan: t.columns.length + 1 }, `↑ ${number(t.from)} rounds before`)) : null, rest = t.total - t.from - t.rows.length;
  const after = rest > 0 ? h('tr', { class: 'end', on: { click: () => act.rounds(t.from + 40) } }, h('td', { colspan: t.columns.length + 1 }, `↓ ${number(rest)} more rounds`)) : t.ended ? h('tr', { class: round >= t.total ? 'end on' : 'end', on: { click: () => act.go(t.last) } }, h('td', { colspan: t.columns.length + 1 }, 'then the check is false, and the loop ends')) : null;
  const top = box.scrollTop, same = box.dataset.loop === `${t.id}:${t.from}`;
  box.dataset.loop = `${t.id}:${t.from}`;
  box.replaceChildren(h('h2', {}, `Rounds of the loop in line ${t.line}`, h('small', { class: 'dim' }, t.late ? `the last ${number(t.total)}. It began before the part that was kept` : plural(t.total, 'round'))), h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'round'), t.columns.map(c => h('th', {}, cut(c, 34))))),
    h('tbody', {}, before, t.rows.map((r, i) => h('tr', { class: r.k === round ? 'on' : '', on: { click: () => act.go(r.step) } }, h('td', { class: 'dim' }, t.late ? '' : r.k + 1), t.columns.map(c => cell(r.values[c], i ? t.rows[i - 1].values[c] : undefined, !i)))), after)));
  if (same) box.scrollTop = top;
  const on = box.querySelector('.on');
  if (on && (on.offsetTop < box.scrollTop + 60 || on.offsetTop > box.scrollTop + box.clientHeight - 30)) box.scrollTop = on.offsetTop - box.clientHeight / 2;
}

// ---------------------------------------------------------------- the card

const TITLES = { crash: 'The program crashed', stopped_itself: 'The program stopped itself', wrong_output: 'Wrong result', test_failed: 'A test failed', never_ends: 'The program never ends', not_finished: 'The program did not end', too_slow: 'Too slow', waits_for_input: 'The program waits for input', used_before_set: 'A value was never set', not_there: 'Something was used that is not there', too_big: 'A number was out of range', still_waits: 'The program still waits', too_much_memory: 'Too much memory', build_failed: 'The build failed', ok: 'Finished without an error' };
/** The small line in a box of the memory picture */
const small = t => { const rest = t.fields.filter(f => f.name !== t.main); return rest.length ? cut(rest.slice(0, 2).map(f => `${f.name} ${f.kind === 'unset' ? '–' : f.text}`).join(', '), 24) : t.main || t.type; };
const big = t => (/^\S+ (=|(became|is|was (copied|set|changed|taken|given|made)|points|has|got|gets|holds|stays)\b)/.test(t) && !/^(it|nobody|memory)\b/.test(t) ? t : t.replace(/^./, x => x.toUpperCase()));      // the name of a variable stays as it is

/** What the marked line says. We stopped an endless program: it did not stop by itself */
const STOPS = { never_ends: 'still here when I stopped it', not_finished: 'still here when I stopped it', too_slow: 'still here when I stopped it', waits_for_input: 'it waits here', still_waits: 'it waits here', wrong_output: 'the wrong output comes from here', test_failed: 'the test fails here', used_before_set: 'it is used here' };
const stopWords = status => STOPS[status] || 'it stopped here';
/** The second half of the headline. "Never ends: did not end" would say it twice, so it names the lines of the loop */
function whyWords(c) {
  if (!/^the program did not end$/i.test(c.why || '')) return c.why || '';
  const lines = [...new Set(c.chain.filter(x => x.kind === 'repeats' && c.stopped && x.file === c.stopped.file).map(x => x.line))].sort((a, b) => a - b);
  return !lines.length ? '' : lines.length === 1 ? `line ${lines[0]} runs again and again` : `lines ${lines[0]} to ${lines[lines.length - 1]} run again and again`;
}
/** Is this name a whole word of the sentence? */
const names = (text, name) => ` ${text} `.split(/[^\w.$[\]>()-]+/).includes(name);
const HEADS = { crash: 'Crashed on ', stopped_itself: 'Stopped itself on ' };
const sameLine = (a, b) => !!a && !!b && a.file === b.file && a.line === b.line;
/** The way of the bad value in the order in which it happened: the places for "Show me how it happened" */
function tourOf(info) {
  const c = info.card, out = [], add = (x, more) => { const old = out.find(o => sameLine(o, x) && o.step === x.step); if (old) Object.assign(old, more, { why: `${old.why}. ${big(x.why)}` }); else out.push({ ...x, ...more }); };
  if (!c.stopped || info.stop < 0) return out;
  for (const x of c.chain) if (x.step >= 0 && x.step <= info.stop && !/^(part|could)$/.test(x.kind)) add(x.kind === 'decided' && c.born && !sameLine(x, c.born) ? { ...x, why: `because of this check, line ${c.born.line} ran` } : x, { made: sameLine(x, c.born) });
  if (c.born && info.born >= 0 && !out.some(x => sameLine(x, c.born))) add({ ...c.born, step: info.born, why: 'it began here' }, { made: true });
  out.sort((a, b) => a.step - b.step);
  add({ ...c.stopped, step: info.stop, why: c.why }, { end: true });
  while (out.length > 8) out.splice(out.findIndex(x => !x.made && !x.end), 1);      // a very long way: the part near the end is the interesting one
  return out;
}
/** The answer: what happened, where it began, and what to do next. tour: { list, i } while we go through the way of the value */
function drawCard(box, info, act, tour) {
  const c = info.card, stop = c.stopped, link = (p, n) => h('button', { class: 'at', title: `${p.file}:${p.line}`, on: { click: () => act.place(p, n) } }, `line ${p.line}`, info.files.length > 1 ? ` of ${p.file.split('/').pop()}` : '');
  const button = (text, f, kind = 'soft', title) => h('button', { class: kind, title, on: { click: e => f(e.currentTarget) } }, text);
  const notes = (c.leaks ? 1 : 0) + c.notes.length + (c.warnings || []).length + (c.help ? 1 : 0) + (c.says || []).length, all = c.chain.length > 1 || (c.more || []).length || notes ? button('All details', act.whole) : null, explore = act.inEditor && info.steps ? button('Explore the run', () => act.mode('all')) : null;
  if (tour) {
    const x = tour.list[tour.i], last = tour.i === tour.list.length - 1;
    return box.replaceChildren(h('div', { class: 'answer' }, h('div', { class: 'head' }, h('span', { class: x.end ? 'bad' : x.made ? 'began' : '' }, big(x.why))), h('p', { class: 'say2' }), h('small', { class: 'dim' }, `${tour.i + 1} of ${tour.list.length}, `, link(x, x.step), x.made ? '. Look here first' : '')),
      h('div', { class: 'todo' }, h('button', { class: 'outline', disabled: !tour.i, on: { click: () => act.tour(tour.i - 1) } }, '‹ Back'), last ? button('Done', act.endTour, 'go') : h('button', { class: 'go', on: { click: () => act.tour(tour.i + 1) } }, 'Next ›'), last ? (info.why ? button('Help me find the line', () => act.why({})) : null) : button('Stop here', act.endTour)));
  }
  if (c.status === 'ok') {
    return box.replaceChildren(h('div', { class: 'answer' }, h('div', { class: 'head' }, h('span', { class: 'good' }, TITLES.ok)),
      info.output.trim() ? h('p', { class: 'full' }, 'It printed ', h('span', { class: 'mono' }, cut(info.output.trim().replace(/\s+/g, ' '), 90))) : null,
      h('p', { class: 'dim' }, `${plural(info.steps, 'step')}, ${plural(info.calls, 'call')}, ${plural(info.loops, 'loop')}`, c.leaks ? `. ${plural(c.leaks.bytes, 'byte')} of memory were never given back` : '')),
      h('div', { class: 'todo' }, info.steps ? button('Watch it run', act.watch, 'go') : null, info.why ? button('The result is wrong', act.wrong) : null, explore, all));
  }
  const born = c.born && !sameLine(c.born, stop) && !/^(never_ends|not_finished|still_waits)$/.test(c.status) ? c.born : null, star = born && c.chain.find(x => sameLine(x, born)), bad = c.bad[0], way = tourOf(info);
  box.replaceChildren(h('div', { class: 'answer' },
    h('div', { class: 'head' }, h('span', { class: 'bad' }, HEADS[c.status] && stop ? [HEADS[c.status], link(stop, info.stop)] : TITLES[c.status]), h('span', {}, whyWords(c) ? `: ${whyWords(c)}` : '')),
    bad && !names(whyWords(c), bad.name) ? h('p', {}, h('span', { class: 'mono' }, `${bad.name} = ${bad.value}`), bad.note ? `  ${bad.note}` : '') : null,
    born ? h('p', { class: 'from' }, h('i', {}, '●'), 'It began on ', link(born, info.born), star ? [': ', h('span', {}, star.why)] : '. Look there first.') : null,
    c.trail === 'lost' && !born ? h('p', { class: 'dim' }, 'I lost the trail here. I do not know where this value came from.') : null),
  h('div', { class: 'todo' }, way.length > 1 ? button('Show me how it happened', () => act.tour(0), 'go') : null,
    info.why && info.stop >= 0 ? button('Help me find the line', () => act.why({}), way.length > 1 ? 'soft' : 'go', 'I ask back, step by step, until we stand at the wrong line (W)') : null,
    c.before && !info.compare ? button('Did it work before?', act.before, 'soft', `I run ${c.before.words} too, and show the first line that does something else`) : null, explore, all));
}
// Two runs were compared: the first difference, with both sides
function sideWords(d, x) {                                     // what this side does at this difference
  if (!x) return 'this side does not come here';
  if (d.kind === 'value') return [d.given ? `calls ${d.given} with ` : null, d.moved ? `writes to ${x.place} of ${x.name}` : x.value === null ? `${x.name || 'the data'} has other content` : [h('span', { class: 'mono' }, `${x.name || 'value'} ${x.says || /^(→|NULL)/.test(x.value) ? '' : '= '}${x.value}`)]];
  return x.stops ? 'the program stops here' : x.next ? [`then line ${x.next.line}: `, h('span', { class: 'mono' }, cut(x.next.text, 60))] : x.left ? 'then an error leaves this function' : 'then this function ends';
}
const noteOf = d => (d.changed ? 'this line was changed' : d.added ? 'this line is new' : d.removed ? 'this line was taken away' : '');
function drawCompare(box, info, act) {
  const c = info.compare, d = c.list[c.first], side = (k, x) => h('button', { class: `box side${k ? ' other' : ''}${c.side === k ? ' here' : ''}`, title: c.side === k ? 'You see this run now' : 'Show this run at this place', on: { click: () => act.side(c, k, x) } },
    h('b', {}, c.labels[k], c.side === k ? h('i', {}, 'shown') : null), h('span', {}, d ? sideWords(d, x) : c.cards[k].status === 'ok' ? 'finished without an error' : c.cards[k].why));
  box.replaceChildren(
    d ? h('button', { class: 'box first', on: { click: () => act.side(c, c.side, c.side ? d.b : d.a) } }, h('b', {}, '● The first difference'), h('span', { class: 'mono' }, d.at.text), h('small', {}, `${d.at.file}:${d.at.line}`, noteOf(d) ? `   ${noteOf(d)}` : ''))
      : h('div', { class: 'box fine' }, h('b', {}, c.output.same ? 'No difference' : 'Only the output is different'), h('small', {}, c.short ? 'as far as both runs were recorded' : 'Both runs do the same.')),
    side(0, d && d.a), side(1, d && d.b), h('span', { class: 'grow' }), h('button', { class: 'all', on: { click: e => act.differences(e.currentTarget) } }, 'All differences'), act.inEditor && info.steps ? h('button', { class: 'all', on: { click: () => act.mode('all') } }, 'Explore the run') : '');
}
function drawDifferences(info, act) {
  const c = info.compare;
  return [h('h3', {}, `${c.labels[0]}  against  ${c.labels[1]}`),
    c.output.same ? h('p', { class: 'dim' }, 'Both printed the same.') : h('p', {}, `The output is different in line ${c.output.line}: `, h('span', { class: 'mono' }, c.output.a === null ? 'nothing' : c.output.a), ' and ', h('span', { class: 'mono' }, c.output.b === null ? 'nothing' : c.output.b)),
    h('div', { class: 'diffs' }, c.list.map((d, i) => h('div', { class: i === c.first ? 'diff made' : 'diff' }, h('div', {}, h('span', { class: 'mono' }, d.at.text), h('small', {}, `${d.at.file}:${d.at.line}  ${noteOf(d)}`)),
      [d.a, d.b].map((x, k) => h('button', { disabled: !x, on: { click: () => { act.close(); act.side(c, k, x); } } }, h('small', {}, c.labels[k]), h('span', {}, sideWords(d, x))))))),
    c.noise ? h('p', { class: 'dim' }, `${plural(c.noise, 'place')} different in every run (time, random numbers) are not counted.`) : null,
    c.touched ? h('p', { class: 'dim' }, 'The program changes files. So the second run may see other files than the first.') : null];
}
// "This is wrong. Why?": one question, and buttons with all possible answers
function drawWhy(box, w, info, act) {
  const row = x => h('button', { class: `ans${/^(line|way|call|miss|none)$/.test(x.answer) ? ' last' : ''}`, on: { click: () => act.answer(x.answer) } }, h('span', {}, h('span', { class: /^(line|way|call|miss|none)$/.test(x.answer) ? '' : 'mono' }, x.text), x.value ? h('b', { class: 'mono' }, x.value) : null), x.note ? h('small', {}, x.note) : null);
  if (!w) return box.replaceChildren(h('div', { class: 'whyhelp' }, h('h3', {}, 'Something is wrong?'), h('p', {}, 'Show me what is wrong. Then I ask back, step by step, until we stand at the wrong line.'),
    info.card.status !== 'ok' && info.stop >= 0 ? h('button', { class: 'go', on: { click: () => act.why({}) } }, info.card.status === 'wrong_output' ? 'Begin at the wrong output' : 'Begin where the program stopped') : null,
    h('ul', {}, h('li', {}, h('button', { class: 'link', on: { click: () => act.tab('output') } }, 'Output'), ': mark the wrong part with the mouse.'), h('li', {}, h('button', { class: 'link', on: { click: () => act.tab('data') } }, 'Data'), ': click on a wrong value.'), h('li', {}, 'Code: click on a line that did not run.'))));
  const { q } = w, p = q.place, where = x => `${x.file}:${x.line}`;
  box.replaceChildren(...[
    h('div', { class: 'whytop' }, w.answers.length ? h('button', { class: 'ghost', on: { click: () => act.unsay(w.answers.length - 1) } }, '‹ Back') : null, h('small', { class: 'dim' }, q.done || q.lost ? '' : `Question ${w.answers.length + 1}`), h('span', { class: 'grow' }), h('button', { class: 'ghost', on: { click: () => act.unsay(-1) } }, 'New question')),
    w.way.length ? h('div', { class: 'crumbs' }, w.way.map((x, i) => [i ? h('i', {}, '›') : null, h('button', { title: `${x.title}\n${x.place ? x.place.text : ''}`, on: { click: () => act.unsay(i) } }, x.place ? `line ${x.place.line}` : 'begin')])) : null,
    q.missing && !q.done ? h('p', { class: 'dim' }, h('span', { class: 'mono' }, `${q.missing.line}  ${q.missing.text}`)) : null,
    h('h3', { class: q.done && p ? 'born' : '' }, q.done && p ? '★ ' : '', q.title),
    p ? h('button', { class: `where${q.done ? ' born' : ''}`, on: { click: () => act.place(p, p.step) } }, h('span', { class: 'mono' }, p.text), h('small', {}, where(p))) : null,
    q.notes.map(t => h('p', { class: 'dim' }, t)),
    q.groups.map(g => (g.more ? h('details', {}, h('summary', {}, `${g.title} (${g.list.length})`), g.list.map(row)) : h('div', { class: 'group' }, g.title ? h('h4', {}, g.title) : null, g.list.map(row)))),
  ].flat(2).filter(Boolean));
}
// The whole way of the bad value, as a list
function drawWay(info, act) {
  const c = info.card, same = (a, b) => !!a && !!b && a.file === b.file && a.line === b.line, row = (x, sign, kind) => h('button', { class: kind, on: { click: () => { act.close(); act.place(x, x.step); } } }, h('i', {}, sign), h('span', {}, h('span', { class: 'mono' }, x.text || x.line), h('small', {}, `${x.file}:${x.line}  ${x.why || ''}`)));
  return [h('h3', {}, c.status === 'ok' ? 'Notes' : `${TITLES[c.status]}: ${c.why}`),
    c.stopped ? h('div', { class: 'stops' }, row({ ...c.stopped, why: 'here it stopped' }, '✕', 'end'), c.chain.filter(x => !same(x, c.stopped) || same(x, c.born)).map(x => row(x, same(x, c.born) ? '●' : '·', same(x, c.born) ? 'made' : ''))) : null,
    c.trail === 'lost' ? h('p', { class: 'dim' }, 'I lost the trail here. I do not know where this value came from.') : null,
    (c.says || []).map(t => h('p', { class: 'dim' }, t)),
    c.help ? [h('h4', {}, 'What this means'), h('p', {}, c.help.means), c.help.check ? h('p', { class: 'dim' }, c.help.check) : null] : null,
    (c.warnings || []).length ? [h('h4', {}, 'The compiler warns about these lines'), h('div', { class: 'stops' }, c.warnings.map(x => row({ ...x, why: x.text, text: x.code, step: -1 }, '!', '')))] : null,
    (c.more || []).length ? [h('h4', {}, 'Further back: lines that had an influence'), h('div', { class: 'stops' }, c.more.map(x => row(x, '·', '')))] : null,
    c.notes.length ? [h('h4', {}, 'Small things that the compiler does not like'), h('div', { class: 'stops' }, c.notes.map(x => row({ ...x, why: x.text, text: '', step: -1 }, '·', '')))] : null,
    c.leaks ? [h('h4', {}, `${plural(c.leaks.bytes, 'byte')} of memory were never given back`), h('div', { class: 'stops' }, c.leaks.places.map(x => row({ ...x, why: 'asked for here', step: -1 }, '·', '')))] : null];
}
