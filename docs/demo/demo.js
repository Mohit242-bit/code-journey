'use strict';
// The demo page: every answer is already in data.js, so no server is needed.
(() => {
  const { runs, data } = window.DEMO_DATA;
  window.DEMO = ({ question, run, with: w = {} }) => {
    if (question === 'runs') return runs;
    const r = data[run], get = (q, what) => { const i = r.all[q + JSON.stringify(what)]; if (i === undefined) throw new Error('not in the demo'); return JSON.parse(r.list[i]); };
    if (question === 'labels') return w.ids.map(id => get('label', { id }));
    if (question === 'rounds') return get('rounds', { id: w.id, from: w.from });
    if (question === 'start' || question === 'time') return get(question, {});
    if (question === 'nearest') { const same = s => s[0] === w.name && s[1] === w.line, later = r.steps.findIndex((s, i) => i > w.n && same(s)); return { n: later >= 0 ? later : r.steps.findIndex(same) }; }
    if (question === 'why') try { return get('why', w); } catch { return { title: 'This demo does not know this answer', notes: ['With the tool on your own computer you can ask about every value and every line.'], groups: [], way: [], place: null, done: true, lost: false, asked: 0 }; }
    return get(question, w);
  };
  addEventListener('DOMContentLoaded', () => {
    const bar = document.getElementById('demo'), text = document.createElement('span');
    text.textContent = 'Demo programs:'; bar.append(text);
    for (const r of runs) { const b = document.createElement('button'); b.textContent = r.title; const mark = () => { for (const x of bar.querySelectorAll('button')) x.classList.toggle('on', x === b); }; b.addEventListener('click', () => { mark(); history.replaceState(null, '', '#'); window.journey.open(r.id); }); bar.append(b); if (r === runs[0]) mark(); }
  });
})();
