'use strict';
// Simple words for the messages of the checker and for the stops of a trail.

const FAILURES = [
  [/division by zero/, () => 'divided by zero'],
  [/null pointer|SEGV on unknown address 0x0000000000[0-9a-f]{2}\b|zero page/, () => 'used an empty pointer (NULL)'],
  [/index (-?\d+) out of bounds for type '.*?\[(\d+)\]/, m => `index ${m[1]} is outside the array, it has places 0 to ${m[2] - 1}`],
  [/index (-?\d+) out of bounds/, m => `index ${m[1]} is outside the array`],
  [/double-free/, () => 'gave the same memory back two times'],
  [/heap-use-after-free/, () => 'used memory that was already given back'],
  [/container-overflow/, () => 'used a place that does not exist in the container'],
  [/alloc-dealloc-mismatch/, () => 'gave the memory back in the wrong way: new needs delete, new[] needs delete[], malloc needs free'],
  [/new-delete-type-mismatch/, () => 'gave an object back as another type'],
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
// The exceptions of the C++ library, in simple words. [its text, our words]
const THROWN = [
  [/__n \(which is (\d+)\) >= (?:this->size\(\)|_Nm) \(which is (\d+)\)/, m => (m[2] === '0' ? `place ${m[1]} does not exist, it is empty` : `place ${m[1]} does not exist, there are only the places 0 to ${m[2] - 1}`)],
  [/__pos \(which is (\d+)\) > (?:this->size\(\)|__size) \(which is (\d+)\)/, m => `place ${m[1]} is outside the text, it has only ${m[2]} letters`],
  [/^(map|unordered_map)::at|_Map_base::at/, () => 'the map has no such key'],
  [/^sto(\w+)$/, (m, type) => (/out_of_range/.test(type) ? `sto${m[1]}() found a number that is too big` : `sto${m[1]}() found no number in the text`)],
  [/^(?:basic_string|basic_string_view).*(?:null|NULL)/, () => 'a text cannot be made from NULL'],
  [/^std::bad_alloc$/, () => 'there was no memory for it'],
  [/^bad optional access/, () => 'the optional is empty'],
  [/^bad_function_call$/, () => 'the function is empty'],
  [/^(vector|basic_string|cannot create std::vector|array|std::bad_array_new_length)/, (m, type) => (/length|bad_array/.test(type) ? 'the size is much too big' : null)],
];
/** { type, text } of an exception -> "out_of_range: place 3 does not exist, …" */
function thrown(x) {
  const type = x.type.replace(/^std::(__cxx11::)?/, '').replace(/^basic_string<char.*$/, 'a text').replace(/^char const\*$/, 'a text');
  for (const [pattern, words] of THROWN) { const m = pattern.exec(x.text), t = m && words(m, type); if (t) return { type, text: t }; }
  return { type, text: x.text };
}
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
    case 'never': if (s.maker) return `this constructor gives ${s.name || 'it'} no value`; return s.name ? `${s.name} gets no value here` : 'this memory gets no value here';
    case 'start': return `${s.name} has this value from the start`;
    case 'filled': return `filled by ${s.name}()`;
    case 'library': return s.lib === 'calloc' ? 'calloc() set it to 0 here' : s.lib ? `written by ${s.lib}()` : s.set ? `${what} was set here` : 'written by a library function';
    case 'inside': return /^operator=$/.test(s.name) ? 'copied here' : !s.made ? `went through ${s.name}()` : /^(basic_string|vector|map|set|list|deque|stack|queue|priority_queue|array|optional|pair|tuple|unordered_\w+|(unique|shared)_ptr|make_\w+)$/.test(s.name) ? 'made here' : `changed by ${s.name}()`;
    case 'library_gave': if (!s.name) return 'made in a library'; return `given back by the library function ${s.name}()`;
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
    case 'thrown': return `the exception ${s.name || ''} is thrown here`.replace('  ', ' ');
    case 'second': return 'here a second pointer to the same memory was made';
    case 'order': return 'this comparison decides the order';
    case 'closes': return 'this makes the ring: the way comes back to the same place';
    case 'size': return 'the size came from here';
    case 'check': return 'this check failed';
    case 'repeats': return 'runs again and again';
    default: return s.kind;
  }
}

module.exports = { failure, thrown, stop, SIGNALS };
