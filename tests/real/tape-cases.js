'use strict';
// Bugs planted into real libraries that other people wrote. The right line was written down before the first run.
// The libraries are NOT part of this project: they are only read from this computer.
// set a: was used to make the rules better.   set b: was only run after that, one time.
const os = require('os');
const path = require('path');

const PY = ['/usr/lib/python3/dist-packages', path.join(os.homedir(), '.local/lib/python3.12/site-packages')], JS = ['/usr/share/nodejs'];
const JAVA = [process.env.JAVAPARSER, path.join(os.homedir(), 'Projects/Cppsight/sourcetrail_reference/bin/app/user/projects/javaparser')].filter(Boolean);
/** where: the folders in which the library may be, copy: what is taken from there -> its new place */
const PROGRAMS = {
  jinja: { language: 'python', where: PY, copy: { jinja2: 'jinja2', markupsafe: 'markupsafe' }, main: 'jinja.py' },
  markdown: { language: 'python', where: PY, copy: { markdown_it: 'markdown_it', mdurl: 'mdurl' }, main: 'markdown.py' },
  yaml: { language: 'python', where: PY, copy: { yaml: 'yaml' }, main: 'yamls.py' },
  packaging: { language: 'python', where: PY, copy: { packaging: 'packaging' }, main: 'versions.py' },
  jsyaml: { language: 'javascript', where: JS, copy: { 'js-yaml': 'js-yaml' }, main: 'yamls.js' },
  semver: { language: 'javascript', where: JS, copy: { semver: 'semver', 'lru-cache': 'node_modules/lru-cache', yallist: 'node_modules/yallist' }, main: 'versions.js' },
  diff: { language: 'javascript', where: JS, copy: { diff: 'diff' }, main: 'diffs.js' },
  handlebars: { language: 'javascript', where: JS, copy: { handlebars: 'handlebars' }, main: 'templates.js' },
  javaparser: { language: 'java', where: JAVA, copy: { src: 'src', target: 'target' }, main: 'src/main/java/Show.java', from: 'Show.java' },
};

const JP = 'src/main/java/com/github/javaparser/', HB = 'handlebars/dist/cjs/handlebars/';
// [name, set, program, file, old text, new text, (only if it is not the first new line: a part of the right line)]
const cases = [
  ['jinja-length', 'a', 'jinja', 'jinja2/runtime.py', 'len(iterable) + self.index + (', 'len(iterable) + self.index0 + ('],
  ['jinja-truncate', 'a', 'jinja', 'jinja2/filters.py', 'result = s[: length - len(end)].rsplit', 'result = s[:length].rsplit'],
  ['jinja-title', 'a', 'jinja', 'jinja2/filters.py', 'item[0].upper() + item[1:].lower()', 'item[0].upper() + item[2:].lower()'],
  ['md-align', 'a', 'markdown', 'markdown_it/rules_block/table.py', 'if charStrAt(t, len(t) - 1) == ":":', 'if charStrAt(t, len(t)) == ":":'],
  ['md-tight', 'a', 'markdown', 'markdown_it/rules_block/list.py', 'level = state.level + 2', 'level = state.level + 1'],
  ['md-columns', 'a', 'markdown', 'markdown_it/rules_block/table.py', '    if columns and columns[-1] == "":\n        columns.pop()\n\n    # header', '    if columns and columns[-1] == " ":\n        columns.pop()\n\n    # header'],
  ['yaml-time', 'a', 'yaml', 'yaml/constructor.py', '            for digit in digits:\n                value += digit*base\n                base *= 60\n            return sign*value\n        else:\n            return sign*int(value)', '            for digit in digits:\n                value += digit*base\n                base += 60\n            return sign*value\n        else:\n            return sign*int(value)', 'base += 60'],
  ['yaml-flow', 'a', 'yaml', 'yaml/scanner.py', '        # Decrease the flow level.\n        self.flow_level -= 1', '        # Decrease the flow level.\n        self.flow_level += 1', 'self.flow_level += 1'],
  ['pack-order', 'a', 'packaging', 'packaging/version.py', 'if pre is None and post is None and dev is not None:', 'if pre is None and post is not None and dev is not None:'],
  ['jsyaml-indent', 'a', 'jsyaml', 'js-yaml/lib/loader.js', '    didReadContent = true;\n    detectedIndent = true;', '    didReadContent = true;\n    detectedIndent = false;', 'detectedIndent = false;'],
  ['jsyaml-octal', 'a', 'jsyaml', 'js-yaml/lib/type/int.js', "'o') return sign * parseInt(value.slice(2), 8)", "'o') return sign * parseInt(value.slice(1), 8)"],
  ['semver-pre', 'a', 'semver', 'semver/classes/semver.js', '    if (this.prerelease.length && !other.prerelease.length) {\n      return -1', '    if (this.prerelease.length && !other.prerelease.length) {\n      return 1', 'return 1'],
  ['semver-tilde', 'a', 'semver', 'semver/classes/range.js', "      // ~1.2.3 == >=1.2.3 <1.3.0-0\n      ret = `>=${M}.${m}.${p\n      } <${M}.${+m + 1}.0-0`", "      // ~1.2.3 == >=1.2.3 <1.3.0-0\n      ret = `>=${M}.${m}.${p\n      } <${M}.${m + 1}.0-0`", '} <${M}.${m + 1}.0-0'],
  ['diff-path', 'a', 'diff', 'diff/lib/diff/base.js', 'addPath.newPos < removePath.newPos', 'addPath.newPos > removePath.newPos'],
  ['diff-hunk', 'a', 'diff', 'diff/lib/patch/create.js', 'lines.length <= options.context * 2 && i', 'lines.length <= options.context * 4 && i'],
  ['hbs-last', 'a', 'handlebars', HB + 'helpers/each.js', 'i === context.length - 1', 'i === context.length'],
  ['hbs-strip', 'a', 'handlebars', HB + 'compiler/whitespace-control.js', '    if (!strip) {', '    if (strip === null) {'],
  ['java-column', 'a', 'javaparser', JP + 'ast/comments/CommentsParser.java', 'currCol = 1;\n                    break;', 'currCol = 0;\n                    break;'],
  // One more was planned here (java-before, in Position.java), but it changed nothing of what the program shows. So it is no bug for us.
  ['java-indent', 'a', 'javaparser', JP + 'ast/visitor/DumpVisitor.java', '\t\t\tfor (final Statement s : n.getStmts()) {\n\t\t\t\ts.accept(this, arg);\n\t\t\t\tprinter.printLn();\n\t\t\t}\n\t\t}\n\t\tprinter.unindent();\n\t}\n\n\t@Override\n\tpublic void visit(final BreakStmt', '\t\t\tfor (final Statement s : n.getStmts()) {\n\t\t\t\ts.accept(this, arg);\n\t\t\t\tprinter.printLn();\n\t\t\t}\n\t\t}\n\t\tprinter.indent();\n\t}\n\n\t@Override\n\tpublic void visit(final BreakStmt', 'printer.indent();'],
  ['java-body', 'a', 'javaparser', JP + 'ast/visitor/DumpVisitor.java', '\t\t\t\tif (i.hasNext()) {\n\t\t\t\t\tprinter.print(", ");\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t\tif (n.getBody() == null) {', '\t\t\t\tif (i.hasNext()) {\n\t\t\t\t\tprinter.print(", ");\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t\tif (n.getType() == null) {', 'if (n.getType() == null) {'],

  ['jinja-batch', 'b', 'jinja', 'jinja2/filters.py', '        if len(tmp) == linecount:', '        if len(tmp) > linecount:'],
  ['jinja-indent', 'b', 'jinja', 'jinja2/filters.py', 'indention + line if line else line for line in lines\n', 'line if line else indention + line for line in lines\n'],
  ['jinja-elif', 'b', 'jinja', 'jinja2/parser.py', '                result.elif_.append(node)', '                node.elif_.append(node)'],
  ['md-heading', 'b', 'markdown', 'markdown_it/rules_block/heading.py', 'while ch == "#" and pos < maximum and level <= 6:', 'while ch == "#" and pos < maximum and level < 2:'],
  ['md-strong', 'b', 'markdown', 'markdown_it/rules_inline/emphasis.py', 'and delimiters[i - 1].end == startDelim.end + 1', 'and delimiters[i - 1].end == startDelim.end - 1'],
  ['md-paren', 'b', 'markdown', 'markdown_it/helpers/parse_link_destination.py', '            if level == 0:\n                break\n            level -= 1', '            if level == 0:\n                break\n            level += 1', 'level += 1'],
  ['yaml-merge', 'b', 'yaml', 'yaml/constructor.py', 'node.value = merge + node.value', 'node.value = node.value + merge'],
  ['yaml-chomp', 'b', 'yaml', 'yaml/scanner.py', '        if chomping is not False:', '        if chomping is not None:'],
  ['yaml-anchor', 'b', 'yaml', 'yaml/serializer.py', '            self.anchors[node] = None\n', '            self.anchors[id(node)] = None\n'],
  ['pack-suffix', 'b', 'packaging', 'packaging/specifiers.py', '_version_split(spec)))[:-1]', '_version_split(spec)))[:-2]'],
  ['jsyaml-comma', 'b', 'jsyaml', 'js-yaml/lib/dumper.js', '      if (!compact || _result !== \'\') {\n        _result += generateNextLine(state, level);\n      }\n\n      if (state.dump && CHAR', '      if (!compact && _result !== \'\') {\n        _result += generateNextLine(state, level);\n      }\n\n      if (state.dump && CHAR'],
  ['jsyaml-clip', 'b', 'jsyaml', 'js-yaml/lib/loader.js', "      } else {\n        state.result += common.repeat('\\n', emptyLines);", "      } else {\n        state.result += common.repeat('\\n', emptyLines + 1);", "repeat('\\n', emptyLines + 1);"],
  ['semver-caret', 'b', 'semver', 'semver/classes/range.js', "debug('no pr')\n      if (M === '0') {", "debug('no pr')\n      if (M === 0) {", 'if (M === 0) {'],
  ['semver-inc', 'b', 'semver', 'semver/classes/semver.js', '        if (this.prerelease.length === 0) {\n          this.patch++', '        if (this.prerelease.length >= 0) {\n          this.patch++'],
  ['diff-common', 'b', 'diff', 'diff/lib/diff/base.js', 'components: path.components.slice(0)', 'components: path.components'],
  ['hbs-each', 'b', 'handlebars', HB + 'helpers/each.js', 'data.index = index;', 'data.index = field.index;'],
  ['hbs-path', 'b', 'handlebars', HB + 'compiler/helpers.js', '        depth++;', '        depth--;'],
  ['java-param', 'b', 'javaparser', JP + 'ast/visitor/DumpVisitor.java', '\t\tfor (int i = 0; i < n.getArrayCount(); i++) {\n\t\t\tprinter.print("[]");\n\t\t}\n\t}\n\n\t@Override\n\tpublic void visit(final ArrayInitializerExpr', '\t\tfor (int i = 1; i < n.getArrayCount(); i++) {\n\t\t\tprinter.print("[]");\n\t\t}\n\t}\n\n\t@Override\n\tpublic void visit(final ArrayInitializerExpr'],
  ['java-comment', 'b', 'javaparser', JP + 'CommentsInserter.java', 'return b.getBegin().line > (endOfA + 1);', 'return b.getBegin().line >= (endOfA + 1);'],
  ['java-parent', 'b', 'javaparser', JP + 'ast/Node.java', '            this.parentNode.childrenNodes.remove(this);', '            parentNode.childrenNodes.remove(this);'],
  ['java-javadoc', 'b', 'javaparser', JP + 'ast/comments/CommentsParser.java', 'javadocComment.setContent(content.substring(1));', 'javadocComment.setContent(content.substring(content.length()));'],
].map(([name, set, program, file, old, now, right]) => ({ name, set, program, file, old, now, right: right || now.split('\n').find((l, i) => l !== old.split('\n')[i]) }));

module.exports = { PROGRAMS, cases };
