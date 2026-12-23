'use strict';
// The messages of the Java compiler in simple words. The number of the line comes from the compiler too.
const { AN, nearName } = require('./helpers');

/** Names from Java itself that people often write with a small mistake */
const CLASSES = ['String', 'System', 'Integer', 'Double', 'Boolean', 'Character', 'Object', 'Math', 'List', 'ArrayList', 'Map', 'HashMap', 'Set', 'HashSet', 'Scanner', 'Arrays', 'Collections', 'Random', 'Thread', 'Exception', 'RuntimeException', 'StringBuilder', 'Long', 'Optional', 'LinkedList', 'Iterator', 'Runnable'];
const PARTS = ['println', 'print', 'printf', 'out', 'length', 'size', 'equals', 'charAt', 'substring', 'contains', 'indexOf', 'toUpperCase', 'toLowerCase', 'parseInt', 'nextInt', 'nextLine', 'getOrDefault', 'containsKey', 'isEmpty', 'add', 'remove', 'put', 'get', 'toString', 'split', 'trim', 'replace'];
const TYPES = { bool: 'boolean', Int: 'int', number: 'int', str: 'String', Bool: 'boolean' };
const bare = t => t.replace(/\b(?:[a-z][\w]*\.)+(?=[A-Z])/g, '');
const short = t => bare(t).replace(/\s+/g, ' ');

/** text = the line of the mistake, whole = the text of the file */
function syntax(message, code = '', text = '', whole = '') {
  const t = message.split('\n')[0], g = r => r.exec(message), id = code.replace(/^compiler\.err\./, '');
  const near = (name, more) => { const q = TYPES[name] || nearName(name, [...new Set([...(whole.match(/\b[A-Za-z_]\w*\b/g) || []), ...more])]); return q ? `. There is a similar name: ${q}` : ''; };
  let m;
  if (/^cant\.resolve/.test(id)) {
    m = g(/symbol:\s+(\w+) ([^\n]+)/);
    if (!m) return `Java does not know a name in this line: ${short(t)}`;
    const word = m[1] === 'method' ? `the function ${short(m[2])}` : m[1] === 'class' ? `the class ${m[2]}` : `the name ${m[2]}`, of = g(/location:\s+(?:variable \w+ of type|class) ([^\n]+)/), name = /^\w+/.exec(m[2]);
    if (m[1] === 'method' && name && /^[A-Z]/.test(name[0]) && (CLASSES.includes(name[0]) || new RegExp(`\\b(class|record) ${name[0]}\\b`).test(whole))) return `${name[0]} is a class: a new object needs the word new`;
    return `Java does not know ${word} here${of && m[1] !== 'class' ? ` (it looked in ${short(of[1])})` : ''}${name ? near(name[0], m[1] === 'class' ? CLASSES : PARTS) : ''}`;
  }
  if (/^incompatible types: int cannot be converted to boolean/.test(t) && /\b(if|while)\s*\([^=!<>]*[^=!<>]=[^=]/.test(text)) return 'one = gives a value to a variable. To compare two values you need ==';
  if ((m = g(/^incompatible types: void cannot be converted to (.+)$/m))) return `this call gives back nothing (void), but here Java needs ${AN(short(m[1]))}`;
  if ((m = g(/^incompatible types: (.+?) cannot be converted to (.+)$/m))) return `this is ${AN(short(m[1]))}, but here Java needs ${AN(short(m[2]))}`;
  if ((m = g(/^incompatible types: possible lossy conversion from (\w+) to (\w+)/))) return `${AN(m[1])} does not fit into ${AN(m[2])}: something could get lost`;
  if (/^incompatible types: unexpected return value/.test(t)) return 'this function gives back nothing (void), so there can be no value behind return';
  if (/^incompatible types: missing return value/.test(t)) return 'this function must give back a value, but behind return there is none';
  if (/^missing\.ret\.stmt/.test(id)) return 'this function must give back a value, but there is a way through it without "return"';
  if (/^expected/.test(id)) return `${t.replace(/ expected$/, '').replace('<identifier>', 'a name')} is missing here`;
  if ((m = g(/^variable (\w+) might not have been initialized/))) return `${m[1]} has perhaps no value yet when this line uses it`;
  if ((m = g(/^variable (\w+) not initialized in the default constructor/))) return `${m[1]} is final, but nothing gives it a value`;
  if ((m = g(/^variable (\w+) is already defined/))) return `the name ${m[1]} is already used for another variable`;
  if ((m = g(/^unreported exception ([\w.]+)/))) return `this can throw ${AN(short(m[1]))}, and Java wants you to say what happens then`;
  if ((m = g(/^exception ([\w.]+) is never thrown/))) return `nothing in this try can throw ${AN(short(m[1]))}, so Java does not allow the catch`;
  if ((m = g(/^exception ([\w.]+) has already been caught/))) return `${AN(short(m[1]))} is already caught by a catch before this one`;
  if ((m = g(/^non-static (\w+) (\S+) cannot be referenced from a static context/))) return `${short(m[2])} belongs to an object, but this code is static: it has no object`;
  if ((m = g(/^class (\w+) is public, should be declared in a file named (\S+)/))) return `the public class ${m[1]} must stand in a file with the name ${m[2]}`;
  if ((m = g(/^cannot assign a value to final variable (\w+)/))) return `${m[1]} is final: it gets its value only once`;
  if (/^unreachable/.test(t)) return 'this line can never run, because the line before always leaves';
  if (/reached end of file/.test(t)) return 'the file ends too early: a } is missing';
  if ((m = g(/^bad operand types for binary operator '(.+?)'\s+first type:\s+(\S+)\s+second type:\s+(\S+)/))) return `${m[1]} does not work with ${AN(short(m[2]))} and ${AN(short(m[3]))}`;
  if ((m = g(/^(\w+) is not abstract and does not override abstract method (\S+) in (\S+)/))) return `the class ${m[1]} must have the function ${short(m[2])}, because ${short(m[3])} asks for it`;
  if ((m = g(/^(\w+) is abstract; cannot be instantiated/))) return `${m[1]} is only a plan (abstract, or an interface). You can only make objects of a class that fills this plan`;
  if ((m = g(/^(?:method|constructor) (\S+) in (?:class|enum|record|interface) \S+ cannot be applied to given types;\s+required:\s+(.+)\s+found:\s+(.+)/))) return `${m[1]}() needs (${short(m[2]).replace('no arguments', '')}), but the call gives (${short(m[3]).replace('no arguments', '')})`;
  if ((m = g(/^package ([\w.]+) does not exist/))) { const q = !/^\s*import\b/.test(text) && nearName(m[1], CLASSES); return q ? `Java does not know ${m[1]} here. There is a similar name: ${q}` : `Java does not find the package ${m[1]}. Is the library (a .jar file) there?`; }
  if (/^unclosed string literal/.test(t)) return 'a text begins in this line, but its end (") is missing';
  if (/^unclosed text block/.test(t)) return 'a text begins here, but its end (""") is missing';
  if (/^(unclosed|empty) character literal/.test(t)) return 'between \' and \' there must be exactly one letter. A longer text needs "';
  if ((m = g(/^illegal character: '(.+?)'/))) return `Java does not know the sign ${m[1].replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))} here`;
  if (/^not a statement/.test(t)) return 'this alone is not a command: nothing happens with the value';
  if (/^'else' without 'if'/.test(t)) return 'this else has no if before it';
  if (/^'catch' without 'try'/.test(t)) return 'this catch has no try before it';
  if (/^'try' without/.test(t)) return 'after try { … } there must be a catch or a finally';
  if (/^break outside/.test(t)) return 'break can only stand inside a loop or a switch';
  if (/^continue outside/.test(t)) return 'continue can only stand inside a loop';
  if (/^local variables referenced from (a lambda|an inner)/.test(t)) return 'a function inside a function can only use variables that never change. This one changes';
  if (/^unexpected type/.test(t) && (m = g(/required: reference\s+found:\s+(\w+)/))) return `between < and > there must be a class. ${m[1]} is none, but ${{ int: 'Integer', char: 'Character' }[m[1]] || m[1][0].toUpperCase() + m[1].slice(1)} is`;
  if (/^unexpected type/.test(t) && /required: variable/.test(message)) return 'only a variable can get a value here';
  if ((m = g(/^(\S+) has private access in (\S+)/))) return `${short(m[1])} is private: only the class ${short(m[2])} itself can use it`;
  if (/^the switch (expression|statement) does not cover/.test(t)) return 'this switch does not say what happens for every possible value';
  if (/^duplicate case label/.test(t)) return 'this case is already there';
  if (/^(unnamed classes|implicitly declared classes)|^class, interface, enum, or record is missing/.test(t) || /^class, interface, enum, or record expected/.test(t)) return 'this stands outside of every class';
  if (/^method does not override/.test(t)) return '@Override says: this function replaces one from the class above. But there is no such function with these values';
  if ((m = g(/^(\w+) cannot be dereferenced/))) return `${AN(m[1])} is a simple value: it has no functions and no fields behind a point`;
  if (/^array creation with both/.test(t)) return 'write new int[3] or new int[] {1, 2, 3}, but not both together';
  if (/^array required, but/.test(t)) return 'only an array has places in [ ]. A list has get(0), a text has charAt(0)';
  if (/^illegal start of/.test(t)) return 'Java did not expect this here';
  if ((m = g(/^duplicate class:? (\S+)/))) return `there are two classes with the name ${short(m[1])}`;
  if (/^incomparable types|^incomparable/.test(t)) return `these two kinds of values can never be the same: ${short(t.replace(/^incomparable types: /, ''))}`;
  if (/^call to super must be first/.test(t)) return 'super(…) or this(…) must be the first command of the constructor';
  return short(t);
}
module.exports = { syntax };
