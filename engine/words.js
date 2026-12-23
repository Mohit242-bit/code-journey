'use strict';
// Simple words for the messages of the checker and for the stops of a trail.

const FAILURES = [
  [/division by zero/, () => 'divided by zero'],
  [/null pointer|SEGV on unknown address 0x0000000000[0-9a-f]{2}\b|zero page/, () => 'used an empty pointer (NULL)'],
  [/index (-?\d+) out of bounds for type '.*?\[(\d+)\]/, m => `index ${m[1]} is outside the array, it has places 0 to ${m[2] - 1}`],
  [/index (-?\d+) out of bounds/, m => `index ${m[1]} is outside the array`],
  [/double-free/, () => 'gave the same memory back two times'],
  [/heap-use-after-free/, () => 'used memory that was already given back'],
  [/heap-buffer-overflow/, (m, all) => `${/WRITE of size/.test(all) ? 'wrote' : 'read'} outside its memory block`],
  [/global-buffer-overflow/, (m, all) => `${/WRITE of size/.test(all) ? 'wrote' : 'read'} outside a global array`],
  [/stack-buffer-(over|under)flow/, () => 'went outside a local array'],
  [/stack-overflow/, () => 'a function calls itself and never stops'],
  [/negative-size-param/, () => 'a size is negative'],
  [/^signed integer overflow: (.*) cannot be represented in type '(.*?)'/, m => `${m[1]} does not fit into the type ${m[2]}`],
  [/^negation of (\S+) cannot be represented in type '(.*?)'/, m => `-(${m[1]}) does not fit into the type ${m[2]}`],
  [/^division of (\S+) by -1 cannot be represented in type '(.*?)'/, m => `${m[1]} / -1 does not fit into the type ${m[2]}`],
  [/signed integer overflow/, () => 'the number is too big for its type'],
  [/shift exponent (-?\d+) is (?:negative|too large for (\d+)-bit)/, m => `shifted by ${m[1]} bits, but only 0 to ${(m[2] || 32) - 1} are possible`],
  [/load of value (\d+), which is not a valid value for type '(.*?)'/, m => `the value ${m[1]} is not possible for the type ${m[2]}`],
  [/attempting free on address which was not malloc/, () => 'gave back memory that was not made with malloc'],
  [/requested allocation size|allocation-size-too-big/, () => 'asked for far too much memory'],
  [/reached.*unreachable|without returning a value/, () => 'the function ended without giving back a value'],
  [/SEGV/, () => 'used a pointer that points nowhere'],
];
function failure(message, all = '') {
  for (const [pattern, words] of FAILURES) { const m = pattern.exec(message); if (m) return words(m, all); }
  return message;
}

const SIGNALS = { 4: 'an instruction that is not allowed', 6: 'abort()', 7: 'a bad memory address', 8: 'a forbidden calculation', 11: 'a bad pointer', 13: 'writing to a closed pipe' };

// One sentence part for a stop: "p became NULL here"
function stop(s, name, value) {
  if (name === 'return' && (s.kind === 'made' || s.kind === 'copied')) return value === undefined ? 'given back here' : `${value} is given back here`;
  const what = name || 'the value', is = value === undefined ? '' : ` = ${value}`;
  switch (s.kind) {
    case 'given': return `given to ${s.fn}() as an argument`;
    case 'copied': return `${what}${is} was copied here`;
    case 'returned': return `given back by ${s.fn}()`;
    case 'made': return `${what} became ${value === undefined ? 'this' : value} here`;
    case 'never': return s.name ? `${s.name} gets no value here` : 'this memory gets no value here';
    case 'start': return `${s.name} has this value from the start`;
    case 'filled': return `filled by ${s.name}()`;
    case 'library': return s.lib === 'calloc' ? 'calloc() set it to 0 here' : s.lib ? `written by ${s.lib}()` : s.set ? `${what} was set here` : 'written by a library function';
    case 'library_gave': return `given back by the library function ${s.name}()`;
    case 'outside': return 'came from outside the program';
    case 'hungry': return s.text;
    case 'unseen': return `${what}${is}: changed by code that I cannot see`;
    case 'waits': return s.thread ? `thread ${s.thread + 1} waits here` : 'the program waits here';
    case 'long_ago': return 'set here, long before the end';
    case 'part': return `made from ${s.name}`;
    case 'decided': return 'this decided that the line runs';
    case 'could': return `${s.name} could have changed here, but this check said no`;
    case 'ring': return 'this makes it point to itself: a ring without an end';
    case 'ended': return 'the function ended here';
    case 'freed': return 'the memory was given back here';
    case 'room': return 'the memory was made here';
    case 'size': return 'the size came from here';
    case 'check': return 'this check failed';
    case 'repeats': return 'runs again and again';
    default: return s.kind;
  }
}

module.exports = { failure, stop, SIGNALS };
