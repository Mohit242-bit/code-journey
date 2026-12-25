'use strict';
// The screen: remembers where we are in the run, asks the engine, and lets draw.js draw.
(() => {
  // How to ask: the browser page asks our small server, VS Code asks the extension, and the demo page has all answers in a file.
  const code = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null, part = document.body.dataset.part || '', waiting = new Map();
  let asked = 0;
  const send = message => (window.DEMO ? Promise.resolve().then(() => window.DEMO(message)) : code ? new Promise((ok, no) => { const id = ++asked; waiting.set(id, { ok, no }); code.postMessage({ ...message, id }); }) : fetch('ask', { method: 'POST', body: JSON.stringify(message) }).then(a => a.json().then(x => { if (!a.ok) throw new Error(x.error); return x; })));
  const ask = (question, what) => send({ question, run: S.run, with: what }).then(x => { $('gone') && $('gone').remove(); return x; }, e => { if (e instanceof TypeError) lost(); throw e; });
  function lost() { if (!$('gone')) document.body.prepend(h('div', { id: 'gone', class: 'gone-note' }, 'The tool is not running any more. Type "cj open" again, and use the new address.')); }

  const S = { run: '', info: null, n: 0, now: null, files: new Map(), file: '', opened: [], open: new Map(), groups: new Set(), kids: new Map(), labels: new Map(), rows: [], rounds: new Map(), roundsFrom: null, watch: [], time: null, playing: 0, why: null, tour: null, mode: part ? 'all' : 'calm' };
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('cj.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('cj.' + k, JSON.stringify(v)); } catch { /* no memory allowed: fine */ } } };

  // ---------------------------------------------------------------- opening a run

  async function openRun(id, first = -1, told = false) {
    stop(); close();
    Object.assign(S, { run: id, files: new Map(), file: '', opened: [], open: new Map(), groups: new Set(), kids: new Map(), labels: new Map(), rounds: new Map(), roundsFrom: null, watch: [], time: null, now: null, why: null, tour: null });
    const info = S.info = await ask('start');
    $('run').textContent = cut([info.name, ...info.args].join(' '), 70);
    document.title = `${[info.name, ...info.args].join(' ')} – Code Journey`;
    mode(!part && store.get('all', false) ? 'all' : 'calm', true);
    $('info').textContent = info.steps ? `${plural(info.steps, 'step')}, ${plural(info.calls, 'call')}, ${plural(info.loops, 'loop')}` : '';
    if (info.lost) $('info').textContent += '. A long run: only the last part was kept';
    NOTHING = info.nothing || 'NULL';
    if (info.threads && !info.language) $('info').textContent += '. Only the main thread is shown';
    if (info.compare) drawCompare($('card'), info, act); else card();
    $('whytab').hidden = !info.why; document.body.classList.toggle('canwhy', !!info.why); drawWhy($('why'), null, info, act);
    if (document.body.dataset.tab === 'why') tab('data');
    if (!info.steps) return drawNoRun(info);
    document.body.classList.remove('norun');
    $('range').max = info.steps - 1;
    $('error').hidden = info.stop < 0;
    const start = /^#(\d+)$/.exec(location.hash);
    const c = info.compare, d = c && c.list[c.first], x = d && (c.side ? d.b : d.a);
    await go(first >= 0 ? first : x ? x.step : start ? Math.min(info.steps - 1, start[1] - 1) : info.first, false, told);
    drawTime(true);
  }
  // The build failed, or there is no recording: show the file and the message.
  function drawNoRun(info) {
    document.body.classList.add('norun');
    const f = info.files[0];
    S.file = f ? f.name : ''; S.opened = f ? [f.name] : []; S.files.set(S.file, { name: S.file, lines: info.text, counts: {}, look: lookOf(S.file), dark: comments(info.text, lookOf(S.file)) });
    drawTabs(); codeRows.set(info.text.length);
    if (info.card.stopped) codeRows.show(info.card.stopped.line - 1, true);
    pathRows.set(0); $('rounds').replaceChildren(); $('say').textContent = info.language ? `The program was not started, because ${{ python: 'Python', javascript: 'JavaScript', java: 'Java' }[info.language] || 'the computer'} cannot read this file.` : 'The program was not started, because it could not be built.'; $('count').textContent = '';
    $('data').replaceChildren(h('div', { class: 'frame' }, h('h3', {}, S.info.language ? 'What is wrong' : 'What the compiler says'), h('div', { class: 'printed' }, info.build || info.card.why || '')));
    $('output').replaceChildren(); if (!part) drawShort();
  }

  // ---------------------------------------------------------------- moving

  let busy = false, wish = null;
  /** Goes to step n. If many wishes come while one is on the way, only the last one counts.
   *  told: VS Code told us to go there, so we do not have to tell it back. */
  async function go(n, keepFile, told) {
    if (!S.info || !S.info.steps || !(n >= 0)) return;
    n = Math.max(0, Math.min(S.info.steps - 1, Math.floor(n)));
    if (busy) { wish = [n, keepFile, told]; return; }
    busy = true;
    try {
      const run = S.run, x = await ask('step', { n });
      if (run === S.run) { S.n = n; S.now = x; S.roundsFrom = null; if (!keepFile) S.file = x.file; await draw(told); }
    } finally { busy = false; }
    if (wish) { const w = wish; wish = null; await go(...w); }
  }
  async function draw(told) {
    const x = S.now;
    drawSentence($('say'), x.say);
    $('count').textContent = `${number(x.n + 1)} / ${number(S.info.steps)}`;
    $('range').value = x.n; $('back').disabled = x.n === 0; $('next').disabled = x.n === S.info.steps - 1;
    if (code) { code.postMessage({ shown: x.n }); if (!told && !wish) code.postMessage({ moved: { n: x.n, file: x.file, line: x.line, notes: x.notes, loops: x.loops, call: x.call, way: x.way } }); } else history.replaceState(null, '', '#' + (x.n + 1));
    if (part === 'data') { drawData($('data'), x.data, act); drawWatch(); return drawOutput(); }              // in VS Code every view only draws its own part
    if (part === 'story') { drawTime(); return drawLoop(); }
    if (S.mode === 'calm') { drawOutput(); return drawShort(); }
    if (!S.files.has(S.file)) await loadFile(S.file);
    drawTabs(); codeRows.set(S.files.get(S.file).lines.length);
    if (S.file === x.file) codeRows.show(x.line - 1);
    drawData($('data'), x.data, act); drawWatch(); drawOutput(); drawTime(); drawLoop();
    if (S.mode === 'all') await drawPath();
  }
  async function loadFile(name) { const f = await ask('file', { name }); f.look = lookOf(name); f.idle = new Set(f.idle); f.dark = comments(f.lines, f.look); S.files.set(name, f); }
  async function openFile(name, line) { if (!S.files.has(name)) await loadFile(name); S.file = name; drawTabs(); codeRows.set(S.files.get(name).lines.length); codeRows.show((line || S.now.line) - 1, true); }

  function play() {
    if (S.playing) return stop();
    if (S.n >= S.info.steps - 1) S.n = -1;
    const tick = async () => { if (!S.playing) return; const t = Date.now(); await go(S.n + 1); if (S.n >= S.info.steps - 1) return stop(); if (S.playing) S.playing = setTimeout(tick, Math.max(0, +$('speed').value - (Date.now() - t))); };
    S.playing = 1; $('play').textContent = 'Pause'; tick();
  }
  function stop() { if (S.playing) clearTimeout(S.playing); S.playing = 0; $('play').textContent = 'Play'; }
  const step = n => { stop(); if (S.tour) { S.tour = null; card(); } return go(n); };
  const round = d => { const l = S.now && S.now.loops[0]; if (l) step(d > 0 ? l.next : l.back); };

  // ---------------------------------------------------------------- code

  const codeRows = new Rows($('code'), 22, i => lineOf(S.file, i));
  /** One line of code with its number, how often it ran, and its values. said: { sign, text }: in the short view the line says why it is shown */
  function lineOf(name, i, said) {
    const f = S.files.get(name), x = S.now;
    if (!f || f.lines[i] === undefined || (i === f.lines.length - 1 && !f.lines[i])) return null;
    const l = i + 1, c = S.info.card, times = f.counts[l], here = x && x.file === name, is = p => p && p.file === name && p.line === l, now = here && x.line === l, note = here && x.notes[l], loop = !said && here && x.loops.find(q => q.line === l && q.file === name);
    const kind = `ln${times ? ' ran' : f.idle && f.idle.has(l) ? ' quiet idle' : ' quiet'}${is(c.stopped) && c.status !== 'ok' ? ' stop' : is(c.born) || (said && said.first) ? ' born' : ''}${now ? ' now' : ' old'}`, text = [];
    if (note) note.forEach((t, k) => text.push(k ? ', ' : '', t.text, t.answer === undefined ? null : h('span', { class: t.answer ? 'yes' : 'no' }, `${t.text ? '  ' : ''}${t.answer ? 'yes' : 'no'}`)));
    if (said) return h('div', { class: kind, data: { line: l, file: name } }, h('i', {}, l), h('span', {}, paint(f.lines[i], f.look, f.dark.get(i))), said.text || text.length ? h('span', { class: 'note' }, said.sign, said.text || text) : null);
    const sign = is(c.stopped) && c.status !== 'ok' ? '✕ ' : is(c.born) ? '● ' : '';
    return h('div', { class: kind, data: { line: l } }, h('i', {}, l), h('u', { title: times ? `This line ran ${times === 1 ? 'once' : times + ' times'}` : '' }, times ? short(times) + '×' : ''), h('span', {}, paint(f.lines[i], f.look, f.dark.get(i))),
      loop ? h('span', { class: 'pill' }, h('button', { 'aria-label': 'Round before', on: { click: e => { e.stopPropagation(); step(loop.back); } } }, '‹'), loop.late ? (loop.done ? 'done' : 'a later round') : loop.done ? `${plural(loop.count, 'round')}, done` : `round ${number(loop.round + 1)}${loop.cut ? '' : ` of ${number(loop.count)}`}`, h('button', { 'aria-label': 'Next round', on: { click: e => { e.stopPropagation(); step(loop.next); } } }, '›')) : null,
      text.length || sign ? h('span', { class: 'note' }, sign, text.length ? text : is(c.stopped) ? (S.info.steps ? stopWords(S.info.card.status) : S.info.language ? 'here it cannot be read' : 'the compiler stops here') : 'look here first') : null);
  }
  // ---------------------------------------------------------------- the calm view: only the answer and the lines that belong to it

  /** calm: the answer. ask: code and questions. all: everything */
  function mode(m, quiet) {
    if (part) { if (m === 'all' && !quiet) code.postMessage({ explore: true }); return; }
    S.mode = m; document.body.dataset.mode = m; $('more').hidden = m === 'all' || !!(S.info && !S.info.steps); $('less').hidden = m === 'calm';
    if (quiet || !S.now) return;
    if (m === 'calm') $('short').scrollTop = 0;
    return draw(true).then(() => { if (m !== 'calm' && S.now) { codeRows.show(S.now.line - 1, true); drawTime(); } });
  }
  function card() {
    const box = $('card'), had = box.contains(document.activeElement);
    drawCard(box, S.info, act, S.tour); box.classList.toggle('touring', !!S.tour);
    if (had) { const b = box.querySelector('.go'); if (b) b.focus({ preventScroll: true }); }      // the buttons are new ones: the keyboard stays at the same place
  }
  async function tour(i) {
    const list = S.tour ? S.tour.list : tourOf(S.info), x = list[i];
    if (!x) return;
    stop(); S.tour = { list, i }; card();
    await go(x.step);
    if (part !== 'story' && S.tour && S.tour.i === i && S.now && S.now.n === x.step) { const say = $('card').querySelector('.say2'); if (say) drawSentence(say, S.now.say); }
  }
  function endTour() { S.tour = null; card(); return go(S.info.first); }

  async function drawShort() {
    const { info, run } = S, c = info.card, box = $('short'), d = info.compare && info.compare.list[info.compare.first], places = [], put = (p, sign, text, kind) => { if (p && p.file && p.line > 0) places.push({ ...p, sign, text, kind }); };
    if (d) { put(d.at, '● ', 'the first difference'); [d.a, d.b].forEach((x, k) => x && x.next && put({ file: x.file, ...x.next }, '', `${info.compare.labels[k]}: goes on here`)); } else if (c.status !== 'ok') {
      const born = c.born && !sameLine(c.born, c.stopped) ? c.born : null, star = born && c.chain.find(x => sameLine(x, born));
      if (S.tour) for (const x of S.tour.list) put(x, x.end ? '✕ ' : x.made ? '● ' : '', x.end ? stopWords(S.info.card.status) : x.why);
      else { put(born, '● ', star ? star.why : 'look here first'); for (const x of c.chain.filter(x => x.kind === 'returned' && !sameLine(x, born) && !sameLine(x, c.stopped)).slice(0, 2)) put(x, '', x.why); }
      if (!S.tour || !S.tour.list.some(x => sameLine(x, c.stopped))) put(c.stopped, '✕ ', info.steps ? stopWords(S.info.card.status) : info.language ? 'here it cannot be read' : 'the compiler stops here');
    }
    for (const name of new Set(places.map(p => p.file))) if (!S.files.has(name)) await loadFile(name).catch(() => {});
    if (run !== S.run) return;
    const out = [], names = [...new Set(places.map(p => p.file))].filter(f => S.files.has(f));
    for (const name of names) {
      const { lines } = S.files.get(name), here = places.filter(p => p.file === name), show = new Set(), empty = l => !(lines[l - 1] || '').trim();
      for (const p of here) for (let l = Math.max(1, p.line - 2); l <= Math.min(lines.length, p.line + 1); l++) if (l === p.line || !empty(l)) show.add(l);
      const all = [...show].sort((a, b) => a - b), rows = [];
      all.forEach((l, i) => {
        const gap = i ? l - all[i - 1] - 1 : 0;
        if (gap === 1) rows.push(lineOf(name, l - 2, {})); else if (gap > 1) rows.push(h('div', { class: 'skip' }, `${gap} more lines`));
        const p = here.find(q => q.line === l && q.sign) || here.find(q => q.line === l);
        rows.push(lineOf(name, l - 1, p ? { sign: p.sign, text: p.text, first: !!d && p === places[0] } : {}));
      });
      out.push(h('div', { class: 'piece' }, h('small', { class: 'dim' }, name), h('div', { class: 'code' }, rows)));
    }
    if (!info.steps) out.push(h('div', { class: 'piece' }, h('small', { class: 'dim' }, info.language ? 'What is wrong' : 'What the compiler says'), h('div', { class: 'printed' }, info.build || c.why || '')));
    else if (!names.length || c.status === 'wrong_output') out.push(h('div', { class: 'piece' }, h('small', { class: 'dim' }, 'What it printed', info.why && info.output.trim() ? '. Something wrong here? Mark it with the mouse' : ''), h('div', { class: 'printed' }, info.output.trim() ? info.output : 'Nothing.')));
    box.replaceChildren(...out);
    const now = box.querySelector('.ln.now'); if (S.tour && now) now.scrollIntoView({ block: 'nearest' });
  }
  const short = n => (n < 1000 ? n : n < 1e6 ? Math.floor(n / 100) / 10 + 'k' : Math.floor(n / 1e5) / 10 + 'M');
  function drawTabs() {
    if (!S.opened.includes(S.file)) S.opened = [S.file, ...S.opened].slice(0, 6);
    const all = S.info.files;
    $('tabs').replaceChildren(...S.opened.map(f => h('button', { class: f === S.file ? 'on' : '', title: f, on: { click: () => openFile(f, S.now && S.now.file === f ? S.now.line : 1) } }, f.split('/').pop())),
      ...(all.length > 1 ? [h('select', { 'aria-label': 'All files that ran', on: { change: e => { if (e.target.value) openFile(e.target.value, 1); } } }, h('option', { value: '' }, plural(all.length, 'file')), all.map(f => h('option', { value: f.name }, f.name)))] : []));
  }

  // ---------------------------------------------------------------- the calls

  const pathRow = i => {
    const r = S.rows[i];
    if (!r) return null;
    const style = { '--d': r.depth <= 6 ? r.depth : 6 + Math.min(3, (r.depth - 6) / 20) };
    if (r.gap) return h('div', { class: 'r gap', style }, '… many calls inside each other …');
    if (r.group) return h('button', { class: 'r', style, on: { click: () => { if (S.groups.has(r.group)) S.groups.delete(r.group); else S.groups.add(r.group); drawPath(true); } } }, h('span', { class: 'tw' }, S.groups.has(r.group) ? '▾' : '▸'), h('span', { class: 'fn' }, r.fn), h('span', { class: 'n' }, `${number(r.count)} times`));
    const l = S.labels.get(r.id), on = S.now && r.id === S.now.call, kind = `r${on ? ' on' : ''}${l && l.stop ? ' err' : l && l.born ? ' src' : ''}`;
    const twist = e => { e.stopPropagation(); S.open.set(r.id, !r.open); drawPath(true); };
    return h('div', { class: kind, style, role: 'button', title: l ? `${l.fn}(${l.args})${l.back ? ' gave back ' + l.back : ''}` : '', on: { click: () => l && step(l.step) } }, h('span', { class: 'tw', on: l && l.kids ? { click: twist } : {} }, l && l.kids ? (r.open ? '▾' : '▸') : l && l.stop ? '✕' : l && l.born ? '●' : ''), h('span', { class: 'fn' }, l && l.stop && l.kids ? '✕ ' : l && l.born && l.kids ? '● ' : '', r.fn), l ? h('span', { class: 'io' }, r.fn === 'main' ? '' : `(${l.args})`, l.back ? h('span', { class: 'out' }, ` → ${l.back}`) : '') : null);
  };
  const pathRows = new Rows($('path'), 24, pathRow), pathRows2 = new Rows($('path2'), 24, pathRow);
  let asking = false;
  pathRows.seen = pathRows2.seen = async (from, to) => {       // the values of the calls are asked for only when a row is seen
    if (asking) return;
    const need = S.rows.slice(from, to).filter(r => r.id !== undefined && !S.labels.has(r.id)).map(r => r.id);
    if (!need.length) return;
    asking = true;
    try { for (const l of await ask('labels', { ids: need })) S.labels.set(l.id, l); } finally { asking = false; }
    pathRows.paint(); pathRows2.paint();
  };
  const loadKids = async id => { if (!S.kids.has(id)) S.kids.set(id, await ask('kids', { id })); return S.kids.get(id); };
  async function drawPath(again) {
    const way = S.now.way, key = S.now.call;
    if (!again && S.pathOf === `${S.run}:${key}`) { pathRows.paint(); pathRows2.paint(); return; }
    S.pathOf = `${S.run}:${key}`;
    const on = new Set(way), rows = [], isOpen = id => (S.open.has(id) ? S.open.get(id) : on.has(id));
    const walk = async (id, fn, depth) => {
      const open = isOpen(id);
      rows.push({ id, fn, depth, open });
      if (!open || rows.length > 200000) return;
      const at = way.indexOf(id);
      if (at >= 0 && way[at + 1] === null) { rows.push({ gap: true, depth: depth + 1 }); const next = way[at + 2]; await more([next]); return walk(next, S.labels.get(next).fn, depth + 1); }
      for (const g of await loadKids(id)) {
        if (g.count <= 3) { for (const k of g.ids) await walk(k, g.fn, depth + 1); continue; }
        const name = `${id}:${g.fn}`, wide = S.groups.has(name);
        rows.push({ group: name, fn: g.fn, count: g.count, depth: depth + 1 });
        for (const k of wide ? g.ids : g.ids.filter(k => on.has(k) || S.special.has(k))) if (S.open.has(k) || on.has(k)) await walk(k, g.fn, depth + 2); else rows.push({ id: k, fn: g.fn, depth: depth + 2, open: false });
      }
    };
    const more = async ids => { ids = ids.filter(id => !S.labels.has(id)); if (ids.length) for (const l of await ask('labels', { ids })) S.labels.set(l.id, l); };
    if (S.specialOf !== S.run) { S.specialOf = S.run; S.special = new Set(); }
    for (const g of await loadKids(-1)) for (const k of g.ids.slice(0, 50)) await walk(k, g.fn, 0);
    S.rows = rows;
    pathRows.set(rows.length); pathRows2.set(rows.length);
    const here = rows.findIndex(r => r.id === key);
    if (here >= 0 && !again) { pathRows.show(here); pathRows2.show(here); }
  }

  // ---------------------------------------------------------------- loop rounds, output, watched values

  async function drawLoop() {
    const l = S.now.loops[0], n = S.n;
    if (!l) return $('rounds').replaceChildren();
    const from = S.roundsFrom !== null ? S.roundsFrom : Math.max(0, Math.floor(l.round / 40) * 40 - (l.round >= l.count && l.count ? 40 * (l.round % 40 === 0) : 0)), key = `${l.id}:${from}`;
    if (!S.rounds.has(key)) S.rounds.set(key, await ask('rounds', { id: l.id, from, count: 40 }));
    if (n === S.n) { drawRounds($('rounds'), S.rounds.get(key), l.round, act); if (!part && S.file === S.now.file) codeRows.show(S.now.line - 1); }      // the table needs room: the line must still be visible
  }
  function drawOutput() {
    const p = S.now.printed, whole = S.info.output, done = p.text.slice(0, p.text.length - p.fresh);
    const at = p.more ? -1 : whole.startsWith(p.text) ? p.text.length : -1, later = at >= 0 ? whole.slice(at) : '';
    $('output').replaceChildren(p.text || later ? h('div', { class: 'printed' }, p.more ? '… ' : '', done, p.fresh ? h('span', { class: 'fresh' }, p.text.slice(-p.fresh)) : '', later ? h('span', { class: 'later' }, later) : '') : h('p', { class: 'sad' }, 'This program printed nothing.'), h('small', { class: 'dim' }, later ? 'The pale part is printed later. ' : '', S.info.why && (p.text || later) ? 'Something wrong here? Mark it with the mouse. ' : ''), S.info.why ? h('button', { class: 'link', on: { click: () => why({ end: true }) } }, 'Is something missing at the end?') : '');
  }
  const chips = (t, v) => h('div', { class: 'chips' }, t.first ? h('i', {}, `${number(t.first)} before … `) : null, t.list.map((x, i) => [i ? h('i', {}, '→') : null, h('button', { class: i === t.now ? 'on' : i > t.now ? 'later' : '', title: `step ${number(x.step + 1)}`, on: { click: () => { close(); step(x.step); } } }, strip(x.text))]), t.total > t.first + t.list.length ? h('i', {}, ` … ${number(t.total - t.first - t.list.length)} more`) : null, t.list.length ? null : h('i', {}, `${v.name} was never written while we watched.`));
  async function drawWatch() {
    if (!S.watch.length) return;
    const n = S.n, list = await Promise.all(S.watch.map(w => ask('history', { addr: w.addr, size: w.size, n: w.step }).then(t => ({ ...t, now: t.list.findLastIndex(x => x.step <= n) }))));
    if (n !== S.n) return;
    const box = h('div', { id: 'watched' }, S.watch.map((w, i) => h('div', { class: 'watch' }, h('header', {}, h('b', {}, w.name), h('small', { class: 'dim' }, w.fn), h('button', { 'aria-label': `Stop watching ${w.name}`, on: { click: () => { S.watch.splice(i, 1); $('watched').remove(); drawWatch(); } } }, '✕')), chips(list[i], w))));
    if ($('watched')) $('watched').remove();
    $('data').prepend(box);
  }

  // ---------------------------------------------------------------- this is wrong. Why?

  /** from: where it begins (see whyFrom in engine/tape/view.js). answers: what was clicked until now. way: the questions before this one */
  async function why(from, answers = [], way = []) {
    stop(); close(); if (S.tour) { S.tour = null; card(); }
    if (S.mode === 'calm') mode('ask', true);
    const run = S.run, q = await ask('why', { ...from, answers });
    if (run !== S.run) return;
    S.why = { from, answers, way, q }; if (code) code.postMessage({ asked: { title: q.title, line: q.place ? q.place.line : 0 } }); tab('why'); drawWhy($('why'), S.why, S.info, act); $('why').scrollTop = 0;
    if (q.place) await place(q.place, q.place.step);
  }
  const answer = a => { const w = S.why; return why(w.from, [...w.answers, a], [...w.way, { title: w.q.title, place: w.q.place }]); };
  const unsay = i => { const w = S.why; if (i >= 0) return why(w.from, w.answers.slice(0, i), w.way.slice(0, i)); S.why = null; drawWhy($('why'), null, S.info, act); };
  // Mark a part of the output with the mouse: "This is wrong. Why?"
  for (const id of ['output', 'short']) $(id).addEventListener('mouseup', () => setTimeout(() => {
    const sel = getSelection(), box = [...$(id).querySelectorAll('.printed')].pop(), raw = String(sel), text = raw.trim();
    if (!S.info || !S.info.why || !text || !box || !S.info.steps || !sel.rangeCount || !box.contains(sel.getRangeAt(0).startContainer)) return;
    const r = sel.getRangeAt(0), before = document.createRange(); before.selectNodeContents(box); before.setEnd(r.startContainer, r.startOffset);
    const at = id === 'output' && S.now.printed.more ? -1 : String(before).length + raw.indexOf(text);
    pop([h('button', { class: 'go', on: { click: () => why({ at, text: text.slice(0, 2000), size: text.length }) } }, 'This is wrong. Why?')], r, 'tiny');
  }));

  // ---------------------------------------------------------------- the time line

  async function drawTime(fresh) {
    const c = $('time'), w = c.clientWidth, high = c.clientHeight, d = devicePixelRatio || 1;
    if (!w || !S.info || !S.info.steps) return;
    if (fresh || !S.time || S.time.for !== w) { const t = await ask('time', { width: w }); t.for = w; S.time = t; }
    const t = S.time, x = c.getContext('2d'), css = getComputedStyle(document.documentElement), colour = k => css.getPropertyValue(k).trim(), one = w / t.width, N = S.info.steps, at = n => (n + 0.5) * w / N;
    c.width = w * d; c.height = high * d; x.scale(d, d);
    x.clearRect(0, 0, w, high);
    const here = at(S.n);
    x.fillStyle = colour('--time');
    for (let i = 0; i < t.width; i++) { const tall = Math.max(4, (high - 13) * t.depth[i] / t.max); x.globalAlpha = i * one <= here ? 0.8 : 0.32; x.fillRect(i * one, high - tall, Math.max(0.8, one - (one > 4 ? 1 : 0)), tall); }
    x.globalAlpha = 1; x.fillStyle = colour('--print');
    for (const p of t.prints) x.fillRect(p * one, 1, Math.max(2, one - 1), 3);
    const mark = (n, k) => { x.fillStyle = colour(k); x.beginPath(); x.arc(Math.min(w - 6, Math.max(6, at(n))), 7, 5, 0, 7); x.fill(); };
    if (S.info.born >= 0 && S.info.card.status !== 'ok') mark(S.info.born, '--amber');
    if (S.info.stop >= 0) mark(S.info.stop, '--red');
    x.fillStyle = colour('--ink'); x.fillRect(Math.min(w - 2, Math.max(0, here - 1)), 0, 2, high);
  }

  // ---------------------------------------------------------------- boxes that open

  let back = null;
  function pop(content, near, kind) {
    const p = $('pop');
    back = back || document.activeElement;
    p.className = 'pop' + (kind ? ' ' + kind : ''); p.replaceChildren(...[content].flat(3).filter(Boolean)); p.hidden = false; p.style.left = p.style.top = '';
    $('veil').hidden = kind !== 'finder';
    if (kind === 'finder') return;
    const b = near.getBoundingClientRect(), w = p.offsetWidth, high = p.offsetHeight;
    p.style.left = Math.max(10, Math.min(innerWidth - w - 10, b.left + b.width / 2 - w / 2)) + 'px';
    p.style.top = (b.bottom + 8 + high < innerHeight ? b.bottom + 8 : Math.max(10, b.top - high - 8)) + 'px';
  }
  function close() { if ($('pop').hidden) return; $('pop').hidden = true; $('veil').hidden = true; if (back && back.isConnected) back.focus({ preventScroll: true }); back = null; }

  async function who(v, near) {
    const n = S.n, [w, t] = await Promise.all([ask('who', { addr: v.addr, size: v.size, n }), ask('history', { addr: v.addr, size: v.size, n })]);
    const row = x => h('button', { class: x.made ? 'made' : '', on: { click: () => { close(); place(x, x.step); } } }, h('i', {}, x.made ? '●' : '·'), h('span', {}, h('span', { class: 'mono' }, x.text), h('small', {}, `${x.file}:${x.line}  ${x.why}`)));
    pop([h('h3', {}, h('span', { class: 'mono' }, v.name, v.kind === 'pointer' ? ' ' : ' = ', cut(v.text, 120))),
      h('h4', {}, 'Who set it?'), w.never ? h('p', {}, 'Nobody set this yet.') : w.lost ? h('p', { class: 'dim' }, 'I lost the trail here. I do not know who set this.') : null, h('div', { class: 'stops' }, w.stops.map(row)),
      w.parts.length ? [h('h4', {}, 'It was made from'), h('div', { class: 'stops' }, w.parts.map(row))] : null,
      t.total > 1 ? [h('h4', {}, `All its values (${number(t.total)})`), chips(t, v)] : null,
      h('div', { class: 'foot' }, w.step >= 0 && w.step !== n ? h('button', { on: { click: () => { close(); step(w.step); } } }, 'Go there') : null, S.info.why ? h('button', { on: { click: () => why({ addr: v.addr, bytes: v.size, n }) } }, 'This value is wrong. Why?') : null, S.watch.some(x => x.addr === v.addr) ? null : h('button', { on: { click: () => { S.watch.push({ ...v, step: n, fn: S.now.fn }); S.watch = S.watch.slice(-5); close(); tab('data'); drawWatch(); $('data').scrollTop = 0; } } }, 'Keep watching it'))], near);
  }
  const place = async (p, n) => { stop(); if (n >= 0) { await go(n); if (S.now.file !== p.file || S.now.line !== p.line) await openFile(p.file, p.line); } else { const x = await ask('nearest', { name: p.file, line: p.line, n: S.n }).catch(() => ({ n: -1 })); if (x.n >= 0) await go(x.n); else await openFile(p.file, p.line).catch(() => {}); } };
  const act = {
    go: step, place, close, who, why, answer, unsay, tour, endTour, mode, inEditor: !!part, tab: t => tab(t),
    watch: () => { if (part) { mode('all'); return step(0).then(play); } mode('all', true); return step(0).then(() => { drawTime(); play(); }); },
    wrong: () => { if (S.mode === 'calm') mode('ask'); tab('output'); },
    thing: (t, near) => pop([h('h3', {}, t.name || t.type), t.gone ? h('p', { class: 'bad' }, 'This memory was given back.') : null, h('div', {}, [...t.fields, ...t.links.map(l => ({ ...l, text: l.to > 0 ? '→' : l.to ? 'not set yet' : NOTHING, kind: l.to > 0 ? 'pointer' : l.to ? 'unset' : 'null' }))].map(f => h('button', { class: f.isNew ? 'v new' : 'v', on: { click: () => who({ ...f, name: `${t.tags[0] || t.name || t.type}: ${f.name}` }, near) } }, h('b', {}, f.name), h('span', { class: f.kind }, f.text)))), h('small', { class: 'dim' }, 'Click a value to see who set it.')], near),
    rounds: from => { S.roundsFrom = from; drawLoop(); },
    whole: near => pop(drawWay(S.info, act), near),
    before: near => {
      const { before } = S.info.card, line = h('code', { class: 'mono' }, before.command), copy = h('button', { class: 'go', on: { click: () => navigator.clipboard.writeText(before.command).then(() => { copy.textContent = 'Copied'; }, () => {}) } }, 'Copy');
      if (code) return code.postMessage({ compare: true });
      pop([h('h3', {}, `Did it work in ${before.words}?`), h('p', {}, 'Then I can run both versions and show the first line that does something else. For a wrong result this is the fastest way. This page starts no programs, so type this in the terminal:'), h('p', { class: 'command' }, line, copy), h('p', { class: 'dim' }, 'Your files and your git stay as they are: the older version is copied into .journey/before.')], near);
    },
    differences: near => pop(drawDifferences(S.info, act), near),
    side: (c, k, x) => { const n = x ? x.step : -1; if (k === c.side) return n >= 0 ? step(n) : undefined; if (code) return code.postMessage({ other: { run: c.runs[k], step: n } }); return openRun(c.runs[k], n); },
  };

  function help(near) {
    const key = (...k) => h('span', {}, k.flatMap((x, i) => [i ? ' ' : '', h('kbd', {}, x)]));
    pop([h('h3', {}, 'Keys'), h('div', { class: 'keysheet' }, ...[[key('←', '→'), 'one step back, one step on'], [key('Shift →'), 'step over: one step on, without the inside of called functions'], [key('↑', '↓'), 'one loop round back or on'], [key('Space'), 'play and pause'], [key('Home', 'End'), 'first and last step'], [key('E'), 'go to the error'], [key('B'), 'go to the place where the bad value began'], [key('W'), 'something is wrong: help me find the line'], [key('/'), 'search a function, a value or a text'], [key('Esc'), 'close a box']].flatMap(([k, t]) => [k, h('span', {}, t)])),
      h('h4', {}, 'Signs'), h('div', { class: 'keysheet' }, h('span', { style: { color: 'var(--amber)' } }, '●'), 'where the bad value began', h('span', { style: { color: 'var(--red)' } }, '✕'), 'where the program stopped', h('span', { class: 'mono dim' }, '5×'), 'how often this line ran', h('span', { class: 'mono' }, '→'), 'a pointer: it holds the place of something else')], near);
  }
  function search() {
    const field = h('input', { type: 'text', placeholder: 'A function, a value like 42, or some text', 'aria-label': 'Search', spellcheck: 'false' }), found = h('div', { class: 'found stops' }, h('p', {}, 'For example: the name of a function, a wrong number from the output, or a word from the code.'));
    let last = '', at = -1;
    const mark = d => { const all = [...found.querySelectorAll('button')]; if (!all.length) return; if (all[at]) all[at].classList.remove('on'); at = (at + d + all.length) % all.length; all[at].classList.add('on'); all[at].scrollIntoView({ block: 'nearest' }); };
    field.addEventListener('input', async () => {
      const q = last = field.value.trim();
      const groups = q ? await ask('find', { text: q }) : [];
      if (q !== last) return;
      at = -1;
      found.replaceChildren(...(groups.length ? groups.flatMap(g => [h('h4', { class: 'dim' }, g.title), ...g.items.map(x => h('button', { on: { click: () => { close(); step(x.step); } } }, h('span', { class: 'mono' }, x.text), h('small', {}, `${x.note}  ${x.place}`)))]) : [h('p', {}, q ? 'Nothing found. I only search in code that really ran.' : '')]));
      mark(1);
    });
    field.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark(e.key === 'ArrowDown' ? 1 : -1); } else if (e.key === 'Enter') { const b = found.querySelector('.on'); if (b) b.click(); } });
    pop([field, found], null, 'finder'); field.focus();
  }
  async function runs(near) {
    const list = await ask('runs'), ago = d => { const m = (Date.now() - new Date(d)) / 60000; return m < 1 ? 'just now' : m < 60 ? `${Math.floor(m)} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : new Date(d).toLocaleDateString('en'); };
    pop([h('h3', {}, 'Saved runs'), h('div', { class: 'runs' }, list.map(r => h('button', { class: r.id === S.run ? 'on' : '', on: { click: () => { location.hash = ''; openRun(r.id); } } }, h('span', { class: 'mono' }, [r.name, ...r.args].join(' ')), h('small', { class: 'dim' }, ago(r.date)), h('small', { class: r.status === 'ok' ? 'yes' : 'bad' }, r.status === 'ok' ? '✓ no error' : '✕ ' + cut(r.why, 60)))))], near);
  }

  // ---------------------------------------------------------------- buttons, keys, sizes

  const tab = name => { document.body.dataset.tab = name; document.querySelectorAll('.switch [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === name)); pathRows2.paint(); };
  document.querySelectorAll('.switch [data-tab]').forEach(b => b.addEventListener('click', () => tab(b.dataset.tab)));
  $('back').onclick = () => step(S.n - 1); $('next').onclick = () => step(S.n + 1); $('over').onclick = () => S.now && step(S.now.over); $('play').onclick = play; $('error').onclick = () => step(S.info.stop);
  $('range').oninput = e => step(+e.target.value);
  $('range').onmousemove = e => { const t = S.time, w = e.target.clientWidth; if (!t) return; const n = Math.min(S.info.steps - 1, Math.floor(e.offsetX / w * S.info.steps)), f = t.names[t.fn[Math.min(t.width - 1, Math.max(0, Math.floor(e.offsetX / w * t.width)))]]; $('tip').textContent = `${f || ''}  step ${number(n + 1)}`; $('tip').style.left = Math.max(50, Math.min(w - 50, e.offsetX)) + 'px'; };
  const choose = m => { S.tour = null; if (!S.info.compare) card(); store.set('all', m === 'all'); return mode(m); };
  $('more').onclick = () => choose('all'); $('less').onclick = () => { stop(); choose('calm'); };
  $('run').onclick = e => runs(e.currentTarget); $('help').onclick = e => help(e.currentTarget); $('search').onclick = search; $('veil').onclick = close;
  const theme = t => { document.documentElement.dataset.theme = t; $('theme').textContent = t === 'dark' ? '☀' : '☾'; $('theme').title = t === 'dark' ? 'Light colours' : 'Dark colours'; drawTime(); };
  $('theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; store.set('theme', t); theme(t); };

  // Click on a line: go to the next time that it runs. Click on a name: who set it?
  for (const id of ['code', 'short']) $(id).addEventListener('click', async e => {
    const line = e.target.closest('.ln'), file = (line && line.dataset.file) || S.file;
    if (!line || String(getSelection())) return;
    const v = e.target.classList.contains('id') && variable(e.target.textContent);
    if (!S.now) return;
    if (v && file === S.now.file) return who(v, e.target);
    if (line.classList.contains('idle') && S.info.why) return why({ name: file, line: +line.dataset.line, n: S.n });
    if (line.classList.contains('ran')) { const x = await ask('nearest', { name: file, line: +line.dataset.line, n: S.n }); if (x.n >= 0) step(x.n); }
  });
  const variable = name => { if (S.now) for (const f of S.now.data.frames) if (!f.waiting) { const r = f.rows.find(x => x.name === name); if (r) return r; } return null; };
  for (const id of ['code', 'short']) $(id).addEventListener('mouseover', e => { if (e.target.classList.contains('id')) { const line = e.target.closest('.ln'), v = S.now && ((line && line.dataset.file) || S.file) === S.now.file && variable(e.target.textContent); e.target.title = v ? `${v.name}${v.kind === 'pointer' ? ' ' : ' = '}${v.text}\nClick: who set it?` : ''; } });
  document.addEventListener('mousedown', e => { if (!$('pop').hidden && !$('pop').contains(e.target)) close(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') return close();
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return;
    if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key === 'k')) { e.preventDefault(); return search(); }
    if (e.ctrlKey || e.metaKey || e.altKey || !S.now) return;
    if (S.tour && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); return tour(S.tour.i + (e.key === 'ArrowRight' ? 1 : -1)); }
    const does = { ArrowRight: () => step(e.shiftKey ? S.now.over : S.n + 1), ArrowLeft: () => step(e.shiftKey ? S.now.overBack : S.n - 1), ArrowDown: () => round(1), ArrowUp: () => round(-1), Home: () => step(0), End: () => step(S.info.steps - 1), e: () => S.info.stop >= 0 && step(S.info.stop), w: () => S.info.why && (S.why ? tab('why') : S.info.stop >= 0 ? why({}) : tab('why')), b: () => S.info.born >= 0 && step(S.info.born), '?': () => help($('help')), ' ': () => play() }[e.key];
    if (!does || (e.key === ' ' && e.target.tagName === 'BUTTON')) return;
    e.preventDefault(); if (e.key !== '?') close(); if (S.mode === 'calm' && !part && !/^[?w]$/.test(e.key)) mode('all', true);      // who uses these keys wants to walk through the run
    does();
  });
  document.querySelectorAll('.split').forEach(s => s.addEventListener('pointerdown', e => {
    const side = s.dataset.split, from = e.clientX, was = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--' + side), 10);
    s.setPointerCapture(e.pointerId); s.classList.add('on');
    const move = q => { const x = Math.max(150, Math.min(innerWidth * 0.45, was + (side === 'left' ? 1 : -1) * (q.clientX - from))); document.documentElement.style.setProperty('--' + side, x + 'px'); store.set(side, x); };
    s.addEventListener('pointermove', move);
    s.addEventListener('pointerup', () => { s.removeEventListener('pointermove', move); s.classList.remove('on'); if (S.now) drawData($('data'), S.now.data, act), drawWatch(); }, { once: true });
  }));
  let sized = 0;
  new ResizeObserver(() => { clearTimeout(sized); sized = setTimeout(() => { codeRows.paint(); pathRows.paint(); pathRows2.paint(); if (S.now) { drawData($('data'), S.now.data, act); drawWatch(); drawTime(); } }, 60); }).observe(document.body);

  if (code) addEventListener('message', e => { const m = e.data, w = waiting.get(m.id); if (w) { waiting.delete(m.id); if (m.error) w.no(new Error(m.error)); else w.ok(m.answer); } else if (m.why) why(m.why); else if (m.tour) tour(0); else if (m.open) openRun(m.open, m.at, true); else if (m.go !== undefined) { stop(); go(m.go, false, true); } });
  for (const side of ['left', 'right']) { const x = store.get(side); if (x) document.documentElement.style.setProperty('--' + side, x + 'px'); }
  if (code) {                                                  // VS Code tells us its colours with a class on the page
    const follow = () => theme(/vscode-(light|high-contrast-light)/.test(document.body.className) ? 'light' : 'dark');
    new MutationObserver(follow).observe(document.body, { attributes: true, attributeFilter: ['class'] }); follow(); code.postMessage({ ready: true });
    if (!S.info) $('say').textContent = 'Run a program with Journey to see its steps here.';
  } else theme(store.get('theme', matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
  tab('data');
  if (!code) ask('runs').then(list => (list.length ? openRun(list[0].id) : $('say').append('There is no saved run here. First: cj run ./program')), () => {});
  window.journey = { go: step, open: openRun, state: S };
})();
