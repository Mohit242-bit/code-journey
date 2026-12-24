'use strict';
// A program that we had to stop. "Never ends" may only be said if the normal program, without our recorder, did not end too.

/** Nobody could look at the normal program. Then we say what we know, and what we do not know. */
function unsure(card, seconds, result, touched) {
  const n = Math.round(result.seconds || seconds), time = `${n} ${n === 1 ? 'second' : 'seconds'}`;
  card.status = 'not_finished';
  card.why = card.why.replace(/^the program did not end/, result.byUser ? `you stopped it after ${time}` : `the program did not end in ${time}`);
  card.says = [`I do not know if it ends later, because recording makes it slower.${touched && !result.byUser ? ' I did not start it a second time without recording: it changes something outside, like a file.' : ''}`];
}

/** What the tests at normal speed told us, in sentences */
function aboutTests(card) {
  const { green, red, alone, all } = card.tests, out = card.says || (card.says = []), others = red.slice(1), few = others.slice(0, 5);
  if (red.length) out.push(`First I ran the tests at normal speed: ${green} green, ${red.length} red${all ? '' : ' (then I stopped, there can be more)'}. Then I recorded the first red one.`);
  if (few.length) out.push(`Also red: ${few.join(', ')}${others.length > few.length ? ` and ${others.length - few.length} more` : ''}`);
  if (alone === 'green') out.push('Alone, this test is green. It is only red after the other tests. So it needs something that they leave behind, like a file or a changed setting.');
  if (alone === 'changes') out.push(`${red[0]} was red at normal speed, but green when I recorded it. So it is not the same in every run. Does it use the time, random numbers, or the memory?`);
  if (alone === 'green') card.why += ' (alone, this test is green)';
}

module.exports = { unsure, aboutTests };
