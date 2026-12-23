'use strict';
// For people who see a mistake for the first time: what does it mean, and what do people usually check?
// A fixed table, written by hand. It explains the KIND of the mistake. What is wrong in this program: only the card says that.
const COMMON = {
  never_ends: ['A loop goes on as long as its check is true. Nothing in these lines makes it false.', 'Which variable should change in every round? Does it change, and in the right direction? Is there a line that ends the loop, like break?'],
  still_waits: ['The program is not broken by itself: it sleeps until something happens that did not happen.', 'Does another part of the program have to send something, or finish first?'],
  waits_for_input: ['The program reads from the keyboard, and nobody typed anything.', null],
  too_much_memory: ['Lists and texts grow as long as somebody puts something in.', 'Does a loop put something into a list in every round? Does it ever end?'],
};
/** [exception, what it means, what to check] */
const PYTHON = [
  ['ZeroDivisionError', 'No number can be divided by 0. The same is true for the rest: a % 0.', 'Where does the number under the line come from? The length of an empty list is 0. Ask first: if numbers: …'],
  ['IndexError', 'A list with n things has the places 0 to n - 1. There is no place n.', 'for x in list: … needs no index at all. If you need one: for i in range(len(list)). The last thing is list[-1].'],
  ['KeyError', 'A dictionary gives you the value for a key. This key was never put in.', 'Is the key written exactly the same (big and small letters, spaces, text or number)? Ask first: if key in ages: …   or use ages.get(key, 0).'],
  ['AttributeError', 'With a point you ask an object for something that belongs to it. This object does not have it. If it is None, then something before gave back nothing.', 'A function without "return" gives back None. So do list.sort(), list.append() and a search that finds nothing. Is the name spelled right?'],
  ['TypeError', 'These kinds of values cannot be used like this. A text and a number, for example, do not mix by themselves.', 'input() and files always give you texts. Make a number first: int(text). Did a function forget its "return"? Then you have None.'],
  ['ValueError', 'The kind of the value is right, but its content is not. int() for example can only read a text that looks like a whole number.', 'What exactly is in the text? An empty line, a space, a point or a comma? You can catch it: try: … except ValueError: …'],
  ['NameError', 'Python does not know this name at this moment.', 'Is it spelled right? Does the line that makes it really run before? Is an import missing? A text needs quotes: "milk".'],
  ['UnboundLocalError', 'If a function gives a value to a name anywhere inside, this name belongs to the function. The variable outside with the same name is then not seen.', 'Give the value to the function as an argument, or set it at the beginning of the function. If you really mean the outer one: global name.'],
  ['RecursionError', 'Every call needs a piece of memory. A function that calls itself again and again uses it up.', 'A function that calls itself needs a check that ends it, and every call must come closer to that end.'],
  ['AssertionError', 'assert means: "I am sure that this is true here". It was not true, so the program stopped itself on purpose.', null],
  ['FileNotFoundError', 'The program looks for a file from the folder in which it was started, not from the folder in which the program is.', 'Is the name spelled right? In which folder did you start it?'],
  ['ModuleNotFoundError', 'import looks for a file with this name in the project and in the installed packages. There is none.', 'Is the name spelled right? Packages are installed with: pip install NAME. Does your project have its own .venv folder? Then it must be installed there.'],
  ['ImportError', 'The module is there, but it has no such name in it.', 'Is the name spelled right? Do two files import each other? Then one of them is not ready yet. Does your own file have the same name as a library, like random.py?'],
  ['StopIteration', 'next() asks for the next thing, but nothing was left.', 'Give next() a value for this case: next(things, None).'],
  ['UnicodeDecodeError', 'The file holds signs in another form than Python expects.', 'Tell open() the form: open(name, encoding="utf-8").'],
  ['KeyboardInterrupt', 'Somebody pressed Ctrl+C.', null],
];
const PYTHON_SYNTAX = [
  [/expected ':'/, 'Lines that begin a block, like if, for, while, def and class, end with a colon.'],
  [/was never closed|closing parenthesis|unmatched/, 'The brackets do not fit together. One is missing, or one is too much. Look also at the line before.'],
  [/unterminated|EOL while scanning|EOF while scanning/, 'A text begins with a quote, but its end is missing.'],
  [/expected an indented block/, 'After a line with a colon, the next lines must stand further to the right.'],
  [/unindent does not match|unexpected indent|inconsistent use of tabs/, 'The spaces at the beginning of a line are important in Python. Lines that belong together must begin at the same place. Do not mix tabs and spaces.'],
  [/Maybe you meant '==' or ':=' instead of '='|cannot assign to/, 'One = gives a value to a name. Two == ask: are they the same?'],
  [/Missing parentheses in call to 'print'/, 'This is written for the old Python 2. Now print needs brackets: print("hello").'],
  [/Perhaps you forgot a comma/, 'Between two things in a list or a call there must be a comma. Is there a sign missing between two values?'],
  [/'return' outside function/, 'return can only stand inside a function. Look at the spaces at the beginning of the line.'],
  [/invalid syntax|invalid/, 'Python does not understand this line. Look at the sign directly before this place, and at the end of the line before.'],
];

const TABLES = { python: { MISTAKES: PYTHON, SYNTAX: PYTHON_SYNTAX } };

function explain(card) {
  if (card.status === 'ok') return null;
  if (COMMON[card.status]) return { means: COMMON[card.status][0], check: COMMON[card.status][1] };
  const t = TABLES[card.language] || {};
  if (card.status === 'build_failed') { const x = (t.SYNTAX || []).find(q => q[0].test(card.why)); return x ? { means: x[1], check: null } : null; }
  if (card.exception) {
    const x = (t.MISTAKES || []).find(q => q[0] === card.exception);
    if (x) return { means: x[1], check: x[2] };
    return { means: 'An exception means: "I cannot go on here". The program leaves one function after the other until somebody catches it. Here nobody did, so it ended.', check: t.catches || 'Should this never happen? Then find out why it did. Can it happen? Then catch it: try: … except …:' };
  }
  return null;
}

module.exports = { explain, TABLES };
