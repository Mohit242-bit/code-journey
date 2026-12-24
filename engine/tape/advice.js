'use strict';
// For people who see a mistake for the first time: what does it mean, and what do people usually check?
// A fixed table, written by hand. It explains the KIND of the mistake. What is wrong in this program: only the card says that.
const COMMON = {
  never_ends: ['A loop goes on as long as its check is true. Nothing in these lines makes it false.', 'Which variable should change in every round? Does it change, and in the right direction? Is there a line that ends the loop, like break?'],
  not_finished: ['A loop goes on as long as its check is true. In the time that I saw, nothing made it false.', 'Which variable should change in every round? Does it change, and in the right direction? Is there a line that ends the loop, like break?'],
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
  ['ModuleNotFoundError', 'Python looks for your modules in the folder of the file that was started, and not in the folder where you are.', 'Start it from the folder that holds the module, with -m and dots in place of /. For example: python3 -m tests.test_shop', /./, x => /, but Python looked in /.test(x.why)],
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

// In JavaScript many different mistakes have the same name. So here the text of the message decides
const JAVASCRIPT = [
  ['TypeError', 'A text can look like a number, but it is still a text: "4" + 2 is "42". Functions for numbers do not work with it.', 'Where does the text come from? What a person types, and what stands in a file, is always a text. Number(text) makes a number.', /\.to(Fixed|Precision|Exponential) is not a function/],
  ['Error', 'Node.js looks for this file from the folder of the file that asks for it, and it is not there.', 'Is the name spelled right (big and small letters too)? Does it need ../ to go one folder up? With import the end .js or .mjs must be written.', /^Cannot find module '[./]/],
  ['Error', 'A package is code of other people. Node.js looks for it in the folder node_modules, and it is not there.', 'Is the name spelled right? Is it in package.json? Then "npm install" in the project folder brings it.', /^Cannot find (module|package) /],
  ['SyntaxError', 'A file must say what it gives to others, and import can only take a name that is given.', 'Is the name spelled right? Is there "export" before it in the other file? A default export is taken without { }.', /does not provide an export|^Named export/],
  ['TypeError', 'undefined means: "there is no value here". null means: "nothing, on purpose". Neither of them has anything inside, so you cannot take something out of it with a point.', 'Is the name after the point spelled right? Did a function forget its "return"? Is an "await" missing? If it may be empty: user?.name', /^Cannot read|^Cannot destructure/],
  ['TypeError', 'undefined and null hold nothing, and you cannot put something into them.', 'The object must be made first: user.address = {}. Is the name before the point spelled right?', /^Cannot set prop/],
  ['TypeError', 'Behind the name before the brackets there is no function. Maybe there is nothing at all.', 'Is the name spelled right (big and small letters)? Is it a field and not a function? Was it given away in the other file (module.exports, export)? map, filter and forEach belong to arrays only.', /is not a function/],
  ['TypeError', 'A name that is made with const keeps its value for ever.', 'Must it change? Then make it with let.', /constant variable/],
  ['TypeError', 'for … of and the three points ... go through arrays, texts, Maps and Sets. A normal object is not like this.', 'For an object: for (const [key, value] of Object.entries(it)). Is an "await" missing?', /not iterable|Spread syntax/],
  ['TypeError', 'reduce() begins with the first thing in the array. In an empty array there is none.', 'Give it a first value: numbers.reduce((a, b) => a + b, 0).', /^Reduce of empty/],
  ['TypeError', 'A class is a plan for objects. Only "new" makes one.', 'new Shop("Bio") and not Shop("Bio").', /without 'new'|is not a constructor/],
  ['TypeError', 'JSON is only text, and it cannot say "the same object again".', 'Which field points back? Leave it out, or write down only its name or number.', /circular/],
  ['TypeError', 'This kind of value cannot be used here.', 'What is really in it? console.log(typeof x, x) shows it.', /./],
  ['ReferenceError', 'A name that is made with let, const or class can be used only after the line that makes it.', 'Move the line up, or call the function later.', /before initialization/],
  ['ReferenceError', 'The class builds on another one. The other one must do its part first.', 'super(…) must be the first line in the constructor.', /super constructor/],
  ['ReferenceError', 'JavaScript does not know this name at this place.', 'Is it spelled right? Names made with let and const are only known between the { } around them. Is a require or an import missing? A text needs quotes: "milk".', /./],
  ['RangeError', 'Every call needs a piece of memory. A function that calls itself again and again uses it up.', 'A function that calls itself needs a check that ends it, and every call must come closer to that end.', /call stack/],
  ['RangeError', 'The number is too small or too big for this.', 'Where does the number come from? Can it be negative?', /./],
  ['SyntaxError', 'JSON is strict: names and texts stand in double quotes, there is no comma after the last thing, and an empty text is no JSON.', 'What exactly is in the text? Print it before you read it. Is it maybe undefined, or an object already?', /JSON/],
];
const JAVASCRIPT_SYNTAX = [
  [/Unexpected end of input|missing \) after|Unexpected token '[)}\]]'|^Missing/, 'The brackets do not fit together. One is missing, or one is too much. Look also at the lines before.'],
  [/Invalid or unexpected token/, 'A text begins with a quote, but its end is missing. Or there is a sign that JavaScript does not know, for example “ instead of ".'],
  [/Unterminated/, 'Something begins here, but its end is missing.'],
  [/has already been declared/, 'The same name is made two times with let or const. Take another name, or leave out the second let.'],
  [/await is only valid/, 'await can only stand in a function with "async" before it.'],
  [/import statement outside a module|Unexpected token 'export'/, 'There are two ways to load other files. For import and export the file must end with .mjs, or package.json needs: "type": "module".'],
  [/does not provide an export/, 'The other file does not give this name away. Is it spelled right? Is "export" missing there? Without { } you get the "export default".'],
  [/Illegal return/, 'return can only stand inside a function. Is there one } too much before?'],
  [/Illegal (break|continue)/, 'break and continue can only stand inside a loop.'],
  [/Invalid left-hand side/, 'On the left side of = there must be a name. Two values are compared with ===.'],
  [/Unexpected|Invalid/, 'JavaScript does not understand this line. Look at the sign directly before this place, and at the end of the line before.'],
];

const JAVA = [
  ['NullPointerException', 'null means: there is nothing here. You can ask an object for a field or call its functions, but not null.', 'Did a function give back null, because it found nothing? Was a field or a place in an array never filled? Ask first: if (x != null) …'],
  ['ArrayIndexOutOfBoundsException', 'An array with n places has the places 0 to n - 1. There is no place n.', 'In a loop: i < a.length, not i <= a.length. Do you use i + 1 or i - 1 in the loop? Then it must end or begin one earlier or later.'],
  ['StringIndexOutOfBoundsException', 'A text with n letters has the places 0 to n - 1. indexOf() gives -1 if it does not find something.', 'How long is the text here? Could it be empty? Did an indexOf() before it give -1?'],
  ['IndexOutOfBoundsException', 'A list with n things has the places 0 to n - 1. There is no place n.', 'In a loop: i < list.size(). for (var x : list) needs no index at all. Is the list maybe empty?'],
  ['NegativeArraySizeException', 'An array cannot have less than 0 places.', 'Where does the number between [ ] come from?'],
  ['ArithmeticException', 'A whole number cannot be divided by 0. The same is true for the rest: a % 0.', 'Where does the number under the line come from? The size of an empty list is 0. Ask first: if (list.isEmpty()) …'],
  ['NumberFormatException', 'parseInt() can only read a text that looks exactly like a whole number.', 'What exactly is in the text? An empty text, a space, a point? text.trim() takes the spaces away. Double.parseDouble() reads 2.5.'],
  ['ClassCastException', '(Dog) animal does not change an object. It only says: "I am sure that this is a Dog". Here it is something else.', 'Ask first: if (animal instanceof Dog dog) …'],
  ['ConcurrentModificationException', 'A list or a map must not change while a for loop goes through it. Then the loop does not know any more where it is.', 'Use list.removeIf(x -> …), or collect the things in a second list and change the first one after the loop.'],
  ['UnsupportedOperationException', 'List.of(), Arrays.asList(), toList() and unmodifiableList() give lists that you cannot change like a normal list.', 'Make a normal list from it: new ArrayList<>(List.of(…)).'],
  ['NoSuchElementException', 'The program asked for the next thing, but nothing was left. Or for the value of an empty Optional.', 'Ask first: hasNext(), isEmpty() or isPresent(). For an Optional: orElse(…).'],
  ['InputMismatchException', 'nextInt() waits for a whole number, but something else was typed.', 'Ask first: scanner.hasNextInt(). A comma or a point is not part of a whole number.'],
  ['IllegalArgumentException', 'The function got a value that it does not accept. It stopped on purpose.', 'What does the function allow? The message often says it.'],
  ['IllegalStateException', 'The object is not ready for this call at this moment. The order of the calls is perhaps wrong.', 'Was something already closed, already used, or not yet started?'],
  ['ArrayStoreException', 'Every array knows the kind of its things. This thing is of another kind.', null],
  ['StackOverflowError', 'Every call needs a piece of memory. A function that calls itself again and again uses it up.', 'A function that calls itself needs a check that ends it, and every call must come closer to that end.'],
  ['OutOfMemoryError', 'Java has only a certain amount of memory, and it is full.', 'Does a loop put something into a list in every round? Does it ever end?'],
  ['ExceptionInInitializerError', 'A static field gets its value when the class is used for the first time. Something went wrong there.', null],
  ['AssertionError', 'assert means: "I am sure that this is true here". It was not true, so the program stopped itself on purpose.', null],
  ['FileNotFoundException', 'The program looks for a file from the folder in which it was started, not from the folder in which the .java file is.', 'Is the name spelled right? In which folder did you start it?'],
  ['NoSuchFileException', 'The program looks for a file from the folder in which it was started, not from the folder in which the .java file is.', 'Is the name spelled right? In which folder did you start it?'],
  ['DateTimeParseException', 'LocalDate.parse() reads dates only in this form: 2024-05-31.', 'Does this day exist? For another form: DateTimeFormatter.ofPattern("dd.MM.yyyy").'],
];
const JAVA_SYNTAX = [
  [/^';' is missing/, 'Every command ends with a semicolon. The place is often the end of the line before.'],
  [/^one = gives/, 'if (a == 5) asks. a = 5 changes a.'],
  [/ is missing here$/, 'Java expected this sign at this place. Look also at the end of the line before.'],
  [/a } is missing/, 'Every { needs its }. Is one missing at the end of a function or of the class?'],
  [/^Java does not know the (function|name) (length|size)\b/, 'An array has a.length, a text has s.length(), and a list has list.size().'],
  [/^Java does not know the sign/, 'Texts need straight quotes: ". Text from a web page or from Word often has other ones: “ ”.'],
  [/needs the word new/, 'new Shop() makes an object of the class Shop. Shop() alone would be a function.'],
  [/There is a similar name/, 'Java wants names exactly, also big and small letters.'],
  [/^Java does not know the class/, 'Is it spelled right (big and small letters)? Is the import missing? For lists: import java.util.*;'],
  [/^Java does not know the/, 'Is it spelled right (big and small letters)? Is it made before this line, and inside the same { }? A text needs quotes: "milk".'],
  [/could get lost/, 'int holds only whole numbers, double also holds 2.5. If you want to cut it: (int) x. Or make the variable a double.'],
  [/^this is an? (text|String), but here Java needs an? (whole number|int|Integer)/, 'A text is no number, also if it looks like one. Make one: Integer.parseInt(text).'],
  [/^this is an? .* but here Java needs/, 'Every variable in Java has one kind (its type). It takes only values of this kind.'],
  [/without "return"/, 'Every way through the function must end with return. What happens if no "if" is true?'],
  [/perhaps no value yet/, 'Give it a value when you make it, for example: int n = 0;'],
  [/already used for another variable/, 'Take another name. Or leave out the type if you only want to give it a new value: n = 5; and not int n = 5;'],
  [/Java wants you to say what happens then/, 'Put try { … } catch (…) { … } around it. Or write "throws …" behind the brackets of your function.'],
  [/this code is static/, 'main() is static. Make an object first: new Shop().add(); or make the other function static too.'],
  [/must stand in a file with the name/, 'Change the name of the file or the name of the class.'],
  [/is final: it gets/, 'If the value should change, leave out the word final.'],
  [/^a text begins/, 'Every text has a " at its beginning and at its end, in the same line.'],
  [/exactly one letter/, "'a' is one letter (char). \"abc\" is a text (String)."],
  [/^[<>]=? does not work with a String/, 'Texts are compared with a.equals(b). Which one comes first in the alphabet: a.compareTo(b) < 0.'],
  [/ does not work with an? /, 'This sign (operator) is not made for these kinds of values.'],
  [/because .+ asks for it/, 'An interface is a promise: every class that "implements" it must have all of its functions.'],
  [/Is the library/, 'Your folder lib/ or target/dependency should hold the .jar file, or write the path into journey.json: "classpath".'],
  [/^this alone is not a command/, 'Did you forget "int x =" before it, or System.out.println( ) around it? For a function you need ( ).'],
  [/^this else has no if/, 'Look at the { } of the if. Is there a ; or a command between the if and the else?'],
  [/variables that never change/, 'Copy the value into a new variable just before: int copy = n; and use copy inside.'],
  [/is private: only/, 'Does the class have a function for it, like getName()? Or make the field not private.'],
  [/^this switch does not say/, 'Add the missing cases, or default -> … for all others.'],
  [/^this stands outside of every class/, 'In Java every function stands inside a class. Is there one } too much before?'],
  [/^@Override says/, 'Is the name spelled right? Do the values in the brackets have the same kinds?'],
  [/is a simple value/, 'int, double, boolean and char are no objects. For a text: String.valueOf(x). To compare: ==.'],
  [/gives back nothing \(void\), so/, 'Change void to the kind of the value, for example int, or write only: return;'],
  [/^Java did not expect this/, 'Look at the line before: is a sign missing there, like ; or ) or }?'],
  [/can never run/, 'Lines after return, break or an endless loop are never reached.'],
  [/ but the call gives /, 'The values in the brackets must fit in number, kind and order.'],
];

const TABLES = { java: { MISTAKES: JAVA, SYNTAX: JAVA_SYNTAX, catches: 'Should this never happen? Then find out why it did. Can it happen? Then catch it: try { … } catch (Exception e) { … }.' }, python: { MISTAKES: PYTHON, SYNTAX: PYTHON_SYNTAX }, javascript: { MISTAKES: JAVASCRIPT, SYNTAX: JAVASCRIPT_SYNTAX, catches: 'Should this never happen? Then find out why it did. Can it happen? Then catch it: try { … } catch (error) { … }. After an "await" too.' } };

function explain(card) {
  if (card.status === 'ok') return null;
  if (COMMON[card.status]) return { means: COMMON[card.status][0], check: COMMON[card.status][1] };
  const t = TABLES[card.language] || {};
  if (card.status === 'build_failed') { const x = (t.SYNTAX || []).find(q => q[0].test(card.why)); return x ? { means: x[1], check: null } : null; }
  if (card.status === 'stopped_itself' || card.status === 'test_failed') if (card.test !== undefined && /^Assertion(Failed)?Error|ComparisonFailure/.test(card.exception || '')) return { means: 'A test calls your code and checks the result. Here the result was not the one that the test wants.', check: 'Is the value wrong, or does the test want something wrong? Is the value wrong: look at the lines above, or ask cj why.' };
  if (card.exception) {
    const x = (t.MISTAKES || []).find(q => q[0] === card.exception && (!q[3] || q[3].test(card.message || '')) && (!q[4] || q[4](card)));
    if (x) return { means: x[1], check: x[2] };
    return { means: 'An exception means: "I cannot go on here". The program leaves one function after the other until somebody catches it. Here nobody did, so it ended.', check: t.catches || 'Should this never happen? Then find out why it did. Can it happen? Then catch it: try: … except …:' };
  }
  return null;
}

module.exports = { explain, TABLES };
