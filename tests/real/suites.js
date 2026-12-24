'use strict';
// A developer changes a line in a real project, and one of its own tests gets red. Do we find the line?
// The projects (networkx, mpmath, jsonschema) are only read from this computer. The right line was written down before the first run.
//   node tests/real/suites.js [names]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { follow } = require('../../engine/session');
const { compareRuns } = require('../../engine/compare');
const { LANGUAGES } = require('../../engine/tape/languages');
const { plant } = require('./tape');
const { inParallel } = require('../bugs');

const WHERE = [path.join(os.homedir(), '.local/lib/python3.12/site-packages'), '/usr/lib/python3/dist-packages'];
/** right: the wrong line, as it stands in the text of "now" */
const bug = (name, project, file, tests, old, now, right = now.trim()) => ({ name, project, file: `${project}/${file}`, tests: `${project}/${tests}`, old, now, right });
const cases = [
  bug('nx-levels', 'networkx', 'algorithms/dag.py', 'algorithms/tests/test_dag.py', 'if indegree_map[child] == 0:', 'if indegree_map[child] <= 1:'),
  bug('nx-nearest', 'networkx', 'algorithms/shortest_paths/weighted.py', 'algorithms/shortest_paths/tests/test_weighted.py', 'elif u not in seen or vu_dist < seen[u]:', 'elif u not in seen or vu_dist > seen[u]:'),
  bug('nx-cost', 'networkx', 'algorithms/shortest_paths/weighted.py', 'algorithms/shortest_paths/tests/test_weighted.py', '            vu_dist = dist_v + cost\n            if cutoff is not None and vu_dist > cutoff:\n                continue\n            if u in dist:\n                u_dist', '            vu_dist = cost\n            if cutoff is not None and vu_dist > cutoff:\n                continue\n            if u in dist:\n                u_dist', 'vu_dist = cost'),
  bug('nx-circles', 'networkx', 'algorithms/cycles.py', 'algorithms/tests/test_cycles.py', '                if closed:\n                    closed[-1] = True\n                unblock_stack = {v}', '                if closed:\n                    closed[-1] = False\n                unblock_stack = {v}', 'closed[-1] = False'),
  bug('nx-number', 'networkx', 'readwrite/gml.py', 'readwrite/tests/test_gml.py', 'elif value < -(2**31) or value >= 2**31:', 'elif value < -(2**31) or value > 2**31:'),
  bug('nx-endless', 'networkx', 'readwrite/gml.py', 'readwrite/tests/test_gml.py', 'text = "+" + text', 'text = "-" + text'),
  bug('js-path', 'jsonschema', 'validators.py', 'tests/test_validators.py', 'error.path.appendleft(path)', 'error.path.append(path)'),
  bug('js-best', 'jsonschema', 'exceptions.py', 'tests/test_exceptions.py', '-len(error.path),', 'len(error.path),'),
  bug('js-words', 'jsonschema', '_utils.py', 'tests/test_validators.py', 'if len(extras) == 1:', 'if len(extras) <= 2:'),
  bug('js-pattern', 'jsonschema', '_utils.py', 'tests/test_validators.py', '"|".join(schema.get("patternProperties", {}))', '"".join(schema.get("patternProperties", {}))'),
  bug('mp-solve', 'mpmath', 'matrices/linalg.py', 'tests/test_linalg.py', 'A[i,k] -= A[i,j]*A[j,k]', 'A[i,k] += A[i,j]*A[j,k]'),
  bug('mp-times', 'mpmath', 'matrices/matrices.py', 'tests/test_matrices.py', 'new[i, j] = other * self[i, j]', 'new[i, j] = other + self[i, j]'),
];
const home = c => WHERE.find(w => fs.existsSync(path.join(w, c.tests))), log = require.main === module ? console.log : () => {};

async function suites(names = []) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-real-tests-')), out = [];
  const list = cases.filter(c => home(c) && LANGUAGES.python.find('/') && (!names.length || names.includes(c.name) || names.includes(c.project)));
  try {
    await inParallel(list, Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2), async c => {
      const lay = kind => { const to = path.join(base, c.name, kind); fs.cpSync(path.join(home(c), c.project), path.join(to, c.project), { recursive: true, dereference: true, filter: f => !/__pycache__|\.journey/.test(f) }); fs.writeFileSync(path.join(to, 'pyproject.toml'), ''); return to; };
      const now = lay('now'), right = plant(c, now), start = { targets: ['-m', 'pytest'], args: [c.tests], input: '', seconds: 40 };
      if (!right) return out.push({ ...c, card: 'other version' });
      const t = Date.now(), r = await follow({ ...start, cwd: now }), { card } = r, ms = Date.now() - t, here = x => !!x && x.file === right.file && x.line === right.line;
      const say = { ...c, line: right.line, ms, steps: r.journey ? r.journey.steps.length : 0, tests: card.tests, made: card };
      say.card = !card.tests || !card.tests.red.length ? 'NOT RED' : here(card.born) ? 'first' : [...card.chain, card.stopped].some(here) ? 'on card' : (card.more || []).some(here) ? 'further' : 'missed';
      if (card.tests && card.tests.red.length) {               // it worked before my change
        const both = { ...start, only: card.tests.red[0], first: true, deep: false, steady: true }, go = async cwd => { const q = await follow({ ...both, cwd }); return { ...q, stdout: '', sources: JSON.parse(fs.readFileSync(path.join(q.folder, 'sources.json'), 'utf8')) }; }, before = lay('before'), [a, b] = await Promise.all([go(before), go(now)]), again = await go(before);
        const x = compareRuns(a, b, { labels: ['before', 'now'], mode: 'before', again }), d = x.list[x.first], at = q => (q && c.file.endsWith(q.file) ? q.line : 0), lines = q => [at(q.b), at(q.b && q.b.next), q.at.old ? 0 : at(q.at)];
        say.compare = !d ? 'no difference' : lines(d).includes(right.line) ? 'first' : x.list.some(q => lines(q).includes(right.line)) ? 'further' : 'other'; say.d = d;
        if (process.argv.includes('--show')) for (const q of x.list.slice(0, 3)) log(`   ${c.name} ${q.kind} ${q.at.file}:${q.at.line} ${q.at.text.slice(0, 70)} | ${JSON.stringify([q.a, q.b].map(z => z && [z.line, z.value, z.next && z.next.line])).slice(0, 200)}`);
      }
      out.push(say);
      log(`${c.name.padEnd(11)} card ${say.card.padEnd(8)} compare ${String(say.compare).padEnd(8)} right ${path.basename(c.file)}:${right.line}, star ${card.born ? path.basename(card.born.file) + ':' + card.born.line : '-'}, ${ms} ms, ${say.steps} steps, ${card.tests ? `${card.tests.green} green ${card.tests.red.length} red` : ''}  ${String(card.why).slice(0, 110)}`);
    });
    return out;
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}
module.exports = { suites };
if (require.main === module) suites(process.argv.slice(2).filter(a => !a.startsWith('--'))).then(all => { const n = (k, w) => all.filter(x => x[k] === w).length; console.log(`${all.length} bugs in real projects with tests. Card: first ${n('card', 'first')}, on the card ${n('card', 'on card')}, further back ${n('card', 'further')}, missed ${n('card', 'missed')}. Compare: first ${n('compare', 'first')}, further ${n('compare', 'further')}`); });
