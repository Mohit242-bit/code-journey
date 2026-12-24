// Uses the library semver (its files are copied beside this one)
const semver = require('./semver');

console.log(['1.2.3', '1.10.0', '1.9.9', '2.0.0', '2.0.0-beta.2', '2.0.0-beta.11', '2.0.0-alpha'].sort(semver.compare).join(' < '));
for (const range of ['~1.2.3', '^1.2.0 || ~3.1', '1.x', '>=1.2.3 <1.9', '1.2 - 1.4', '^0.2.3']) console.log(range, '=', ['0.2.9', '0.3.0', '1.2.3', '1.2.9', '1.4.5', '1.10.0', '3.1.7'].filter(v => semver.satisfies(v, range)).join(', '));
for (const kind of ['major', 'minor', 'patch', 'prerelease']) console.log(kind, semver.inc('1.2.3-rc.1', kind));
console.log(semver.maxSatisfying(['1.2.3', '1.4.0', '2.0.0'], '1.x'), semver.minVersion('>1.2.3').version, semver.diff('1.2.3', '1.3.0'), semver.coerce('v2.7-old').version);
console.log(new semver.Range('^1.2.3').range, semver.intersects('^1.2.0', '<1.1.0'), semver.valid('01.2.3'));
