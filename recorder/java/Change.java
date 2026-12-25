package _cj_;

// Puts our notes into the text of a Java program, and compiles this new text. The files of the user are only read.
// Java's own compiler reads the program for us, so we know the type of everything and never have to guess.
// The number of lines stays the same: so every line number that Java prints is still right.
// The kinds of places are explained in engine/tape/read.js. The notes (R.s, R.v, …) are in R.java.

import com.sun.source.tree.*;
import com.sun.source.util.*;
import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import javax.lang.model.element.*;
import javax.lang.model.type.*;
import javax.lang.model.util.*;
import javax.tools.*;

public final class Change {
  static final String R = "_cj_.R.";

  // ---------------------------------------------------------------- small things

  /** A new text, and the number of its place. before, after: what has to stand around a call that gives nothing back */
  static final class Out { final String t; final int k; String before = "", after = ""; Out(String t, int k) { this.t = t; this.k = k; } }
  static final class Cut { final int from, to; final String t; Cut(int from, int to, String t) { this.from = from; this.to = to; this.t = t; } }
  static final class Site { int id, up, file; int[] at; String kind, name; Map<String, Object> more; }
  /** A function that we are in. level: 0 everything, 1 only lines, 2 only its beginning and end, 3 nothing */
  static final class Fn { int site, level; Fn up; boolean lambda, hasThis, late; String me = "null"; TypeMirror gives; final Deque<Round> rounds = new ArrayDeque<>(); final Deque<Loop> loops = new ArrayDeque<>(); }
  static final class Round { final int loop; boolean mark; Round(int loop) { this.loop = loop; } }
  static final class Loop { final int site; final String label; Loop(int site, String label) { this.site = site; this.label = label; } }
  static final class Var { final String shown; final Fn fn; final int loop; Var(String shown, Fn fn, int loop) { this.shown = shown; this.fn = fn; this.loop = loop; } }
  static final class Cls { TypeElement type; String name; Cls up; int site; boolean unnamed, outerCalls; Fn fn; }
  static final class Raw { final String t; Raw(String t) { this.t = t; } }

  static String json(Object x) {
    StringBuilder b = new StringBuilder();
    if (x instanceof Raw) return ((Raw) x).t;
    if (x instanceof String) {
      b.append('"');
      for (char c : ((String) x).toCharArray()) if (c == '"' || c == '\\') b.append('\\').append(c); else if (c < 32 || c == 0x2028 || c == 0x2029 || (c >= 0xD800 && c < 0xE000)) b.append(String.format("\\u%04x", (int) c)); else b.append(c);
      return b.append('"').toString();
    }
    if (x instanceof int[]) { for (int i : (int[]) x) b.append(b.length() > 0 ? "," : "").append(i); return "[" + b + "]"; }
    if (x instanceof Collection) { for (Object y : (Collection<?>) x) b.append(b.length() > 0 ? "," : "").append(json(y)); return "[" + b + "]"; }
    if (x instanceof Map) { for (Map.Entry<?, ?> q : ((Map<?, ?>) x).entrySet()) b.append(b.length() > 0 ? "," : "").append(json(q.getKey())).append(':').append(json(q.getValue())); return "{" + b + "}"; }
    return String.valueOf(x);
  }
  static Map<String, Object> map(Object... all) { Map<String, Object> m = new LinkedHashMap<>(); for (int i = 0; i < all.length; i += 2) m.put((String) all[i], all[i + 1]); return m; }
  static ExpressionTree bare(ExpressionTree n) { while (n instanceof ParenthesizedTree) n = ((ParenthesizedTree) n).getExpression(); return n; }
  /** Things that only newer versions of Java have */
  static Object call(Object x, String method) {
    for (Class<?> c = x.getClass(); c != null; c = c.getSuperclass()) for (Class<?> i : c.getInterfaces()) if (i.getName().startsWith("com.sun.source.tree.")) try { return i.getMethod(method).invoke(x); } catch (ReflectiveOperationException e) { /* perhaps the next one has it */ }
    return null;
  }

  // ---------------------------------------------------------------- the whole program

  static Trees trees; static SourcePositions where; static Types types; static Elements elements;
  static int next = 1;
  static final StringBuilder sites = new StringBuilder(), info = new StringBuilder();
  static final Map<Element, Integer> fileOfClass = new HashMap<>();
  static final Map<String, Integer> levels = new HashMap<>();  // a function in which our notes make a problem gets fewer notes
  static final Map<Element, String> statics = new HashMap<>(); // the shown name of a variable of a class
  static String mainClass = "";

  static TypeMirror type(Tree n) { try { return trees.getTypeMirror(new TreePath(root, n)); } catch (RuntimeException e) { return null; } }
  static Element element(Tree n) { try { return trees.getElement(new TreePath(root, n)); } catch (RuntimeException e) { return null; } }
  static TreePath root;
  /** The class around it that stands directly in a file */
  static Element outermost(Element c) { while (c != null && c.getEnclosingElement() != null && c.getEnclosingElement().getKind() != ElementKind.PACKAGE) c = c.getEnclosingElement(); return c; }
  static int fileOf(Element c) { Integer f = fileOfClass.get(outermost(c)); return f == null ? -1 : f; }
  static boolean ours(Element c) { return fileOf(c) >= 0; }
  static boolean isStatic(Element e) { return e.getModifiers().contains(Modifier.STATIC); }
  static String binary(TypeElement t) { return elements.getBinaryName(t).toString(); }

  // ---------------------------------------------------------------- one file

  final CompilationUnitTree unit; final String src, path; final int file; final int[] starts;
  int up = 0; Fn fn = null; Cls cls = null; boolean quiet = false, keep = false, fixed = false; String label = null; int moduleSite;
  final List<Site> all = new ArrayList<>(); final Map<Integer, Site> byId = new HashMap<>(); final Map<Element, Var> vars = new HashMap<>();
  final List<int[]> functions = new ArrayList<>();             // [first line, last line, start] of every function, to find it again when the compiler complains

  Change(CompilationUnitTree unit, int file) throws IOException {
    this.unit = unit; this.file = file; this.src = unit.getSourceFile().getCharContent(true).toString(); this.path = Path.of(unit.getSourceFile().toUri()).toString();
    int n = 1;
    for (int i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) n++;
    starts = new int[n];
    for (int i = src.indexOf('\n'), k = 1; i >= 0; i = src.indexOf('\n', i + 1)) starts[k++] = i + 1;
  }

  // ---- places

  int start(Tree n) { return (int) where.getStartPosition(unit, n); }
  int end(Tree n) { return (int) where.getEndPosition(unit, n); }
  boolean real(Tree n) { return n != null && start(n) >= 0 && end(n) > start(n); }          // the compiler adds things that nobody wrote
  int lineOf(int at) { int i = Arrays.binarySearch(starts, at); return i >= 0 ? i + 1 : -i - 1; }
  int site(int from, int to, String kind, String name, Map<String, Object> more) {
    Site s = new Site(); int a = lineOf(from), b = lineOf(to);
    s.id = next++; s.up = up; s.file = file; s.at = new int[] { a, from - starts[a - 1], b, to - starts[b - 1] }; s.kind = kind; s.name = name; s.more = more;
    all.add(s); byId.put(s.id, s);
    if (kind.equals("function")) info.append("line\t").append(s.id).append('\t').append(file).append('\t').append(a).append('\t').append(b).append('\n');
    return s.id;
  }
  int site(Tree n, String kind, String name, Object... more) { return site(start(n), end(n), kind, name, map(more)); }
  /** A line of the program: R needs to know where it is */
  int line(Tree n, String kind, String name, Object... more) { int k = site(n, kind, name, more); int[] at = byId.get(k).at; info.append("line\t").append(k).append('\t').append(file).append('\t').append(at[0]).append('\t').append(at[2]).append('\n'); return k; }
  void more(int k, Object... what) { byId.get(k).more.putAll(map(what)); }
  <T> T under(int k, Supplier<T> f) { int old = up; up = k; try { return f.get(); } finally { up = old; } }
  Out sub(int k, ExpressionTree n) { return under(k, () -> expr(n)); }

  static boolean word(char c) { return Character.isJavaIdentifierPart(c); }
  /** The source text from a to b, with some pieces exchanged */
  String cut(int a, int b, List<Cut> parts) {
    parts.sort(Comparator.comparingInt((Cut c) -> c.from).thenComparingInt(c -> c.to));
    StringBuilder out = new StringBuilder(); int at = a;
    for (Cut c : parts) {
      if (c.from > at) out.append(src, at, c.from);
      if (!c.t.isEmpty() && word(c.t.charAt(0)) && (out.length() > 0 ? word(out.charAt(out.length() - 1)) : c.from > 0 && word(src.charAt(c.from - 1)))) out.append(' ');
      out.append(c.t); at = Math.max(at, c.to);
    }
    if (b > at) out.append(src, at, b);
    return out.toString();
  }
  String text(Tree n) { return src.substring(start(n), end(n)); }
  /** The next place that is not a space or a comment */
  int skip(int at) {
    for (;;) {
      if (at < src.length() && Character.isWhitespace(src.charAt(at))) at++;
      else if (src.startsWith("//", at)) { at = src.indexOf('\n', at); if (at < 0) return src.length(); } else if (src.startsWith("/*", at)) at = src.indexOf("*/", at) + 2; else return at;
    }
  }
  int find(char c, int at) { while (src.charAt(at = skip(at)) != c) at++; return at; }
  int nameAt(int from, String name) { for (int i = src.indexOf(name, from); i >= 0; i = src.indexOf(name, i + 1)) if ((i == 0 || !word(src.charAt(i - 1))) && (i + name.length() >= src.length() || !word(src.charAt(i + name.length())))) return i; return from; }
  int nameOf(VariableTree v) { Tree t = v.getType(); int from = start(v), to = t != null && real(t) && start(t) >= from ? end(t) : from; return nameAt(to, v.getName().toString()); }

  // ---- types

  /** int -> I, a thing with a name -> nothing */
  static String letter(TypeMirror t) {
    if (t == null) return "";
    switch (t.getKind()) { case INT: return "I"; case LONG: return "J"; case DOUBLE: return "D"; case BOOLEAN: return "Z"; case CHAR: return "C"; case FLOAT: return "F"; case BYTE: return "B"; case SHORT: return "S"; default: return ""; }
  }
  static final Set<String> BOXES = Set.of("java.lang.Integer", "java.lang.Long", "java.lang.Double", "java.lang.Boolean", "java.lang.Character", "java.lang.Float", "java.lang.Byte", "java.lang.Short");
  static boolean known(TypeMirror t) { return t != null && t.getKind() != TypeKind.ERROR && t.getKind() != TypeKind.VOID && t.getKind() != TypeKind.NULL && t.getKind() != TypeKind.NONE && t.getKind() != TypeKind.OTHER; }
  static String full(TypeMirror t) { return t instanceof DeclaredType ? ((TypeElement) ((DeclaredType) t).asElement()).getQualifiedName().toString() : ""; }
  static boolean isText(TypeMirror t) { return full(t).equals("java.lang.String"); }
  /** note(k, x). An Integer must stay an Integer for the compiler: else list.remove(x) could suddenly mean something else */
  String note(String name, TypeMirror t, String before, String x) {
    if (!known(t)) return x;
    String box = full(t), s = R + name + letter(t) + "(" + before + "," + x + ")";
    return BOXES.contains(box) ? "((" + box + ")" + s + ")" : s;
  }

  // ---- values that the compiler knows already: 5, "a", 60 * 60. They must stay as they are

  static Object constant(ExpressionTree n) {
    n = bare(n);
    if (n instanceof LiteralTree) return ((LiteralTree) n).getValue();
    if (n instanceof IdentifierTree || n instanceof MemberSelectTree) { Element e = element(n); return e instanceof VariableElement ? ((VariableElement) e).getConstantValue() : null; }
    if (n instanceof UnaryTree && !n.getKind().name().endsWith("CREMENT")) {
      Object x = constant(((UnaryTree) n).getExpression());
      if (x == null) return null;
      if (n.getKind() == Tree.Kind.UNARY_MINUS) return x instanceof Integer ? (Object) (-(Integer) x) : x instanceof Long ? (Object) (-(Long) x) : x instanceof Double ? (Object) (-(Double) x) : x instanceof Float ? (Object) (-(Float) x) : new Raw(n.toString());
      return n.getKind() == Tree.Kind.LOGICAL_COMPLEMENT && x instanceof Boolean ? (Object) !(Boolean) x : n.getKind() == Tree.Kind.UNARY_PLUS ? x : new Raw(n.toString());
    }
    if (n instanceof BinaryTree) {
      Object a = constant(((BinaryTree) n).getLeftOperand()), b = constant(((BinaryTree) n).getRightOperand());
      if (a == null || b == null) return null;
      if (a instanceof Integer && b instanceof Integer) { int x = (Integer) a, y = (Integer) b; switch (n.getKind()) { case PLUS: return x + y; case MINUS: return x - y; case MULTIPLY: return x * y; case DIVIDE: if (y != 0) return x / y; return null; case REMAINDER: if (y != 0) return x % y; return null; default: } }
      if (a instanceof Number && b instanceof Number && (a instanceof Double || b instanceof Double)) { double x = ((Number) a).doubleValue(), y = ((Number) b).doubleValue(); switch (n.getKind()) { case PLUS: return x + y; case MINUS: return x - y; case MULTIPLY: return x * y; case DIVIDE: return x / y; default: } }
      if (n.getKind() == Tree.Kind.PLUS && (a instanceof String || b instanceof String) && !(a instanceof Raw) && !(b instanceof Raw)) return String.valueOf(a) + b;
      if ((n.getKind() == Tree.Kind.DIVIDE || n.getKind() == Tree.Kind.REMAINDER) && !(b instanceof Double) && !(b instanceof Float)) return null;
      return new Raw(n.toString());
    }
    if (n instanceof ConditionalExpressionTree) { ConditionalExpressionTree c = (ConditionalExpressionTree) n; Object t = constant(c.getCondition()), a = constant(c.getTrueExpression()), b = constant(c.getFalseExpression()); return t == null || a == null || b == null ? null : t instanceof Boolean ? ((Boolean) t ? a : b) : new Raw(n.toString()); }
    if (n instanceof TypeCastTree) { Object x = constant(((TypeCastTree) n).getExpression()); TypeMirror t = type(n); return x == null || t == null || !(t.getKind().isPrimitive() || isText(t)) ? null : new Raw(n.toString()); }
    return null;
  }
  static boolean isConstant(ExpressionTree n) { ExpressionTree b = bare(n); return b.getKind() == Tree.Kind.NULL_LITERAL || constant(b) != null; }
  static String quoted(String t) { return json(t); }
  static String valueWord(Object x) {
    if (x == null) return "n";
    if (x instanceof String) { String t = (String) x; return t.length() <= 300 ? "s" + quoted(t) : "S" + t.length() + " " + quoted(t.substring(0, 300)); }
    if (x instanceof Boolean) return (Boolean) x ? "T" : "F";
    if (x instanceof Double || x instanceof Float) return "f" + x;
    if (x instanceof Character) { char c = (Character) x; return "r" + quoted(c == '\n' ? "'\\n'" : c == '\t' ? "'\\t'" : c == 0 ? "'\\0'" : "'" + c + "'"); }
    if (x instanceof Raw) return "r" + quoted(((Raw) x).t.length() > 60 ? "…" : ((Raw) x).t);
    return "i" + x;
  }

  // ---------------------------------------------------------------- expressions

  /** Is there an x instanceof Shop s in it? Then s must be known behind it, and a note around it would hide s */
  static boolean binds(Tree n) {
    boolean[] yes = { false };
    new TreeScanner<Void, Void>() {
      public Void visitInstanceOf(InstanceOfTree i, Void v) { if (i.getPattern() != null) yes[0] = true; return super.visitInstanceOf(i, v); }
      public Void visitLambdaExpression(LambdaExpressionTree l, Void v) { return null; }
      public Void visitNewClass(NewClassTree l, Void v) { return scan(l.getArguments(), v); }
    }.scan(n, null);
    return yes[0];
  }
  /** a() && (x = b()) > 0: the compiler must still see that x has a value now */
  static boolean gives(Tree n) {
    boolean[] yes = { false, false };
    new TreeScanner<Void, Void>() {
      public Void visitBinary(BinaryTree b, Void v) { if (b.getKind() == Tree.Kind.CONDITIONAL_AND || b.getKind() == Tree.Kind.CONDITIONAL_OR) yes[0] = true; return super.visitBinary(b, v); }
      public Void visitAssignment(AssignmentTree a, Void v) { yes[1] = true; return super.visitAssignment(a, v); }
      public Void visitLambdaExpression(LambdaExpressionTree l, Void v) { return null; }
    }.scan(n, null);
    return yes[0] && yes[1];
  }
  static boolean open(ExpressionTree n) { return binds(n) || gives(n); }

  /** Nothing is noted here. Only functions inside are changed: they run later */
  String plain(Tree n) {
    if (fn != null && fn.level > 0) return text(n);
    List<Cut> cuts = new ArrayList<>();
    boolean q = quiet;
    quiet = false;
    new TreeScanner<Void, Void>() {
      public Void visitLambdaExpression(LambdaExpressionTree l, Void v) { cuts.add(new Cut(start(l), end(l), lambda(l).t)); return null; }
      public Void visitNewClass(NewClassTree c, Void v) { if (c.getClassBody() != null) cuts.add(new Cut(start(c.getClassBody()), end(c), unnamed(c))); scan(c.getArguments(), v); return null; }
    }.scan(n, null);
    quiet = q;
    return cut(start(n), end(n), cuts);
  }
  Out other(Tree n) { return new Out(plain(n), site(n, "other", n.getKind().name().toLowerCase())); }

  Out expr(ExpressionTree n) {
    if (quiet) return new Out(plain(n), 0);
    boolean k = keep, f = fixed;
    keep = false; fixed = false;
    try {
      if (n instanceof ParenthesizedTree) { keep = k; fixed = f; ExpressionTree x = ((ParenthesizedTree) n).getExpression(); Out o = expr(x); return new Out(cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(x), end(x), o.t)))), o.k); }
      ExpressionTree b = n;
      if (isConstant(b) && (f || !(b instanceof IdentifierTree || b instanceof MemberSelectTree))) return new Out(text(n), site(n, "const", "", "value", valueWord(constant(b))));
      switch (n.getKind()) {
        case IDENTIFIER: return name((IdentifierTree) n);
        case MEMBER_SELECT: return select((MemberSelectTree) n);
        case ARRAY_ACCESS: return item((ArrayAccessTree) n);
        case METHOD_INVOCATION: return invoke((MethodInvocationTree) n);
        case NEW_CLASS: return make((NewClassTree) n);
        case NEW_ARRAY: return array((NewArrayTree) n, null);
        case LAMBDA_EXPRESSION: return lambda((LambdaExpressionTree) n);
        case CONDITIONAL_EXPRESSION: return choice((ConditionalExpressionTree) n);
        case INSTANCE_OF: return isA((InstanceOfTree) n);
        case TYPE_CAST: return cast((TypeCastTree) n);
        case ASSIGNMENT: { int w = site(n, "walrus", ""); Out o = under(w, () -> assign((AssignmentTree) n)); more(w, "parts", new int[] { o.k }); return new Out(o.t.startsWith("(") ? o.t : "(" + o.t + ")", w); }
        case SWITCH_EXPRESSION: return choose((SwitchExpressionTree) n);
        case PREFIX_INCREMENT: case PREFIX_DECREMENT: case POSTFIX_INCREMENT: case POSTFIX_DECREMENT: return step((UnaryTree) n);
        default:
      }
      if (n instanceof CompoundAssignmentTree) return change((CompoundAssignmentTree) n);
      if (n instanceof BinaryTree) return two((BinaryTree) n, k);
      if (n instanceof UnaryTree) return one((UnaryTree) n, k);
      return other(n);
    } finally { keep = k; fixed = f; }
  }
  /** A value that is put into a byte, short or char: there "5" must stay "5" */
  Out fixed(ExpressionTree n) { fixed = true; try { return expr(n); } finally { fixed = false; } }

  // ---- names

  Fn home() { Fn f = fn; while (f != null && f.lambda) f = f.up; return f; }       // the function that "this" belongs to
  Map<String, Object> whose(Var v) {
    Map<String, Object> m = map("scope", v.fn == fn ? "l" : "f", "owner", v.fn == null ? 0 : v.fn.site);
    if (v.fn != fn && v.loop != 0) m.put("loop", v.loop);
    return m;
  }
  int thisSite(Tree n, boolean silent) { Fn h = home(); int k = site(n, "name", "this", "scope", h == null ? "x" : h == fn ? "l" : "f", "owner", h == null ? 0 : h.site); if (silent) more(k, "silent", 1); return k; }
  void nullable(int k, TypeMirror t, String why) { if (why != null && t != null && !t.getKind().isPrimitive()) info.append("null\t").append(k).append('\t').append(why).append('\n'); }

  Out name(IdentifierTree n) {
    String name = n.getName().toString();
    if (name.equals("this")) { int k = thisSite(n, false); return new Out(R + "v(" + k + ",this)", k); }
    if (name.equals("super")) return other(n);
    Element e = element(n);
    if (!(e instanceof VariableElement)) return other(n);
    if (e.getKind() == ElementKind.FIELD || e.getKind() == ElementKind.ENUM_CONSTANT) {
      if (isStatic(e)) return fromClass(n, (VariableElement) e);
      String self = selfFor(e);
      if (self == null) return other(n);
      int k = site(n, "attr", name);
      more(k, "of", under(k, () -> thisSite(n, true)));
      nullable(k, type(n), why(n));
      return new Out(note("at", type(n), k + "," + self + ",\"" + name + "\"", name), k);
    }
    Var v = vars.get(e);
    if (v == null) return other(n);
    int k = site(start(n), end(n), "name", v.shown, whose(v));
    nullable(k, type(n), why(n));
    return new Out(note("v", type(n), "" + k, name), k);
  }
  /** What stands before a field or a function of the class: this, or Shop.this inside a smaller class. null: we cannot write it here */
  String selfFor(Element e) {
    if (home() == null || !home().hasThis) return null;
    TypeElement owner = (TypeElement) e.getEnclosingElement();
    for (Cls c = cls; c != null; c = c.up) if (types.isSubtype(types.erasure(c.type.asType()), types.erasure(owner.asType()))) return c == cls ? "this" : c.unnamed ? null : c.type.getSimpleName() + ".this";
    return null;
  }
  /** A variable of a class: count, Shop.count, Integer.MAX_VALUE, Color.RED */
  Out fromClass(ExpressionTree n, VariableElement e) {
    if (e.getKind() == ElementKind.ENUM_CONSTANT) return new Out(text(n), site(n, "const", "", "value", "r" + quoted(e.getSimpleName().toString())));
    if (!ours(e.getEnclosingElement())) return e.getConstantValue() != null ? new Out(text(n), site(n, "const", "", "value", valueWord(e.getConstantValue()))) : other(n);
    int k = site(n, "name", shown(e), "scope", "g", "home", fileOf(e.getEnclosingElement()));
    nullable(k, type(n), why(n));
    return new Out(note("v", type(n), "" + k, text(n)), k);
  }
  /** Two classes in one file can both have a "count". Then we say Shop.count */
  static String shown(VariableElement e) {
    return statics.computeIfAbsent(e, q -> {
      int same = 0;
      Deque<Element> open = new ArrayDeque<>(List.of(outermost(e)));
      while (!open.isEmpty()) for (Element x : open.pop().getEnclosedElements()) { if (x instanceof TypeElement) open.push(x); if (x.getKind() == ElementKind.FIELD && isStatic(x) && x.getSimpleName().equals(e.getSimpleName())) same++; }
      return same > 1 ? e.getEnclosingElement().getSimpleName() + "." + e.getSimpleName() : e.getSimpleName().toString();
    });
  }

  /** How does Java name this value in "because … is null"? */
  static String why(ExpressionTree n) {
    n = bare(n);
    if (n instanceof MethodInvocationTree) { String t = said(n); return t == null ? null : "the return value of \"" + t + "\""; }
    String t = said(n);
    return t == null ? null : "\"" + t + "\"";
  }
  static String said(ExpressionTree n) {
    n = bare(n);
    if (n instanceof LiteralTree) return String.valueOf(((LiteralTree) n).getValue());
    if (n instanceof IdentifierTree) {
      Element e = element(n);
      if (e instanceof VariableElement && e.getKind() == ElementKind.FIELD && !((IdentifierTree) n).getName().contentEquals("this")) return (isStatic(e) ? binary((TypeElement) e.getEnclosingElement()) : "this") + "." + e.getSimpleName();
      return e instanceof VariableElement ? ((IdentifierTree) n).getName().toString() : null;
    }
    if (n instanceof MemberSelectTree) {
      Element e = element(n);
      if (!(e instanceof VariableElement)) return null;
      if (isStatic(e)) return binary((TypeElement) e.getEnclosingElement()) + "." + e.getSimpleName();
      String o = said(((MemberSelectTree) n).getExpression());
      return o == null ? null : o + "." + e.getSimpleName();
    }
    if (n instanceof ArrayAccessTree) { String a = said(((ArrayAccessTree) n).getExpression()), i = said(((ArrayAccessTree) n).getIndex()); return a == null ? null : a + "[" + (i == null ? "..." : i) + "]"; }
    if (n instanceof MethodInvocationTree) {
      Element e = element(((MethodInvocationTree) n).getMethodSelect());
      if (!(e instanceof ExecutableElement)) return null;
      StringBuilder b = new StringBuilder();
      for (VariableElement p : ((ExecutableElement) e).getParameters()) b.append(b.length() > 0 ? ", " : "").append(shortType(types.erasure(p.asType())));
      return binary((TypeElement) e.getEnclosingElement()) + "." + e.getSimpleName() + "(" + b + ")";
    }
    return null;
  }
  static String shortType(TypeMirror t) {
    if (t instanceof ArrayType) return shortType(((ArrayType) t).getComponentType()) + "[]";
    String n = t instanceof DeclaredType ? binary((TypeElement) ((DeclaredType) t).asElement()) : t.toString();
    return n.equals("java.lang.Object") ? "Object" : n.equals("java.lang.String") ? "String" : n;
  }

  // ---- obj.name, list[i]

  boolean isWord(ExpressionTree n, String w) { return n instanceof IdentifierTree && ((IdentifierTree) n).getName().contentEquals(w); }
  Out select(MemberSelectTree n) {
    String name = n.getIdentifier().toString();
    ExpressionTree o = bare(n.getExpression());
    if (name.equals("class")) return new Out(text(n), site(n, "const", "", "value", "r" + quoted("class " + text(n.getExpression()))));
    Element e = element(n);
    if (!(e instanceof VariableElement) || name.equals("this") || isWord(o, "super")) return other(n);
    if (isStatic(e)) return fromClass(n, (VariableElement) e);
    int k = site(n, "attr", name);
    nullable(k, type(n), why(n));
    if (isWord(o, "this")) { more(k, "of", under(k, () -> thisSite(o, true))); return home() == null || !home().hasThis ? new Out(text(n), k) : new Out(note("at", type(n), k + ",this,\"" + name + "\"", text(n)), k); }
    Out x = sub(k, n.getExpression());
    more(k, "of", x.k);
    return new Out(note("a", type(n), k + ",\"" + name + "\"", R + "o(0," + x.t + ")" + src.substring(end(n.getExpression()), end(n))), k);
  }
  /** a[i] -> [the text of the whole, the place of a, the place of i]. old: the place that reads the value before it is changed (a[i] += 1) */
  String index(ArrayAccessTree n, int k, int old) {
    Out a = sub(k, n.getExpression()), i = sub(k, n.getIndex());
    more(k, "of", a.k, "key", i.k);
    if (old != 0) more(old, "of", a.k, "key", i.k);
    return cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(n.getExpression()), end(n.getExpression()), R + "o(0," + a.t + ")"), new Cut(start(n.getIndex()), end(n.getIndex()), (old != 0 ? R + "xo(" + old + "," : R + "x(") + i.t + ")"))));
  }
  Out item(ArrayAccessTree n) { int k = site(n, "item", ""); nullable(k, type(n), why(n)); return new Out(note("i", type(n), "" + k, index(n, k, 0)), k); }

  // ---- calls

  static final Set<String> VALUES = Set.of("java.lang.String", "java.lang.Math", "java.lang.StrictMath", "java.lang.Integer", "java.lang.Long", "java.lang.Double", "java.lang.Character", "java.lang.Boolean", "java.lang.Float", "java.lang.Byte", "java.lang.Short", "java.lang.Number", "java.lang.Enum", "java.lang.Class", "java.util.Objects", "java.lang.System", "java.util.Scanner", "java.util.Random", "java.io.PrintStream", "java.lang.Throwable", "java.math.BigDecimal", "java.math.BigInteger", "java.lang.CharSequence");
  static final Pattern LOOKS = Pattern.compile("get|getOrDefault|getFirst|getLast|getKey|getValue|get(As|If).*|size|isEmpty|isPresent|contains.*|indexOf|lastIndexOf|keySet|values|entrySet|iterator|listIterator|hasNext|next|peek.*|stream|equals|hashCode|toString|length|charAt|subList|toArray|element|first|last|firstKey|lastKey|firstEntry|lastEntry|floor.*|ceiling.*|higher.*|lower.*|headMap|tailMap|of|copyOf|copyOfRange|asList|unmodifiable.*|empty.*|joining|comparing.*|reverseOrder|max|min|frequency|deepToString|substring|orElse|orElseThrow");
  static final Pattern OUTSIDE = Pattern.compile("java\\.io\\.(FileWriter|FileOutputStream|RandomAccessFile)|java\\.net\\..*|java\\.sql\\..*|javax\\.sql\\..*|java\\.lang\\.ProcessBuilder");
  /** 1 a function of the project, 2 perhaps (it depends on the object), 4 it only looks and changes nothing, 8 it changes something outside: a file, the network */
  static int how(ExecutableElement m) {
    TypeElement c = (TypeElement) m.getEnclosingElement();
    if (ours(c)) return m.getModifiers().contains(Modifier.ABSTRACT) || m.getModifiers().contains(Modifier.NATIVE) ? 2 : isSilent(m) ? 0 : 1;
    String owner = c.getQualifiedName().toString(), name = m.getSimpleName().toString();
    int how = isStatic(m) || m.getKind() == ElementKind.CONSTRUCTOR || c.getModifiers().contains(Modifier.FINAL) ? 0 : 2;
    if (VALUES.contains(owner) || LOOKS.matcher(name).matches()) how |= 4;
    if (OUTSIDE.matcher(owner).matches() || (owner.equals("java.nio.file.Files") && name.matches("write.*|delete.*|move|copy|create.*|newBufferedWriter|newOutputStream|set.*")) || (owner.equals("java.io.File") && name.matches("delete.*|mkdirs?|createNewFile|renameTo")) || (owner.equals("java.lang.Runtime") && name.equals("exec")) || (owner.equals("java.io.PrintWriter") && m.getKind() == ElementKind.CONSTRUCTOR && m.getParameters().size() > 0 && m.getParameters().get(0).asType().toString().matches("java\\.lang\\.String|java\\.io\\.File"))) how = 8;
    return how;
  }
  /** Functions that the compiler writes itself: values() of an enum, name() of a record */
  static boolean isSilent(ExecutableElement m) {
    Element c = m.getEnclosingElement();
    if (c.getKind() == ElementKind.ENUM && isStatic(m) && (m.getSimpleName().contentEquals("values") || m.getSimpleName().contentEquals("valueOf"))) return true;
    return !(trees.getTree(m) instanceof MethodTree) || elements.getOrigin(m) != Elements.Origin.EXPLICIT;
  }

  List<Object> args(List<? extends ExpressionTree> all, int k, List<Cut> cuts) {
    List<Object> out = new ArrayList<>();
    for (ExpressionTree a : all) { Out o = sub(k, a); out.add(new ArrayList<Object>(List.of("", o.k))); cuts.add(new Cut(start(a), end(a), o.t)); }
    return out;
  }
  Out invoke(MethodInvocationTree n) {
    ExpressionTree f = bare(n.getMethodSelect());
    Element e = element(f);
    boolean dot = f instanceof MemberSelectTree;
    String name = dot ? ((MemberSelectTree) f).getIdentifier().toString() : f instanceof IdentifierTree ? ((IdentifierTree) f).getName().toString() : "";
    if (!(e instanceof ExecutableElement)) return other(n);
    ExecutableElement m = (ExecutableElement) e;
    TypeMirror gives = type(n);
    boolean nothing = gives == null || gives.getKind() == TypeKind.VOID;
    int k = site(n, "call", name), how = how(m);
    List<Cut> cuts = new ArrayList<>();
    String before; Object of = 0;
    ExpressionTree on = dot ? ((MemberSelectTree) f).getExpression() : null;
    if (isStatic(m)) {
      before = R + "c(" + k + "," + how + ")";
      more(k, "method", 0, "on", m.getEnclosingElement().getSimpleName().toString());
      if (name.equals("exit") && m.getEnclosingElement().toString().equals("java.lang.System")) { ExpressionTree a = n.getArguments().get(0); Out o = sub(k, a); more(k, "of", 0, "args", List.of(List.of("", o.k))); Out out = new Out(cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(a), end(a), R + "exit(" + o.t + ")")))), k); out.before = before + ";"; return out; }
    } else if (on == null || isWord(bare(on), "super") || bare(on) instanceof MemberSelectTree && ((MemberSelectTree) bare(on)).getIdentifier().contentEquals("super")) {
      String self = on == null ? selfFor(m) : home() != null && home().hasThis ? "this" : null;
      if (self == null && !nothing) self = "null";
      before = self == null ? "" : R + "cm(" + k + "," + how + "," + self + ")";
      of = under(k, () -> thisSite(f, true)); more(k, "method", 1);
      if (on != null) more(k, "above", 1);
    } else {
      Out o = sub(k, on);
      of = o.k; before = ""; more(k, "method", 1);
      cuts.add(new Cut(start(on), end(on), R + "m(" + k + "," + how + "," + o.t + ")"));
    }
    more(k, "of", of, "args", args(n.getArguments(), k, cuts));
    String t = cut(start(n), end(n), cuts);
    if (nothing) { Out o = new Out(t, k); o.before = before.isEmpty() ? "" : before + ";"; o.after = R + "rv(" + k + ");"; return o; }
    nullable(k, gives, why(n));
    return new Out(note("r", gives, before.isEmpty() ? "" + k : before, t), k);
  }
  static boolean hasMaker(TypeElement c) {
    for (Element e = c; e instanceof TypeElement && ours(e); e = ((TypeElement) e).getSuperclass() instanceof DeclaredType ? ((DeclaredType) ((TypeElement) e).getSuperclass()).asElement() : null)
      for (Element m : e.getEnclosedElements()) if (m.getKind() == ElementKind.CONSTRUCTOR && !isSilent((ExecutableElement) m)) return true;
    return false;
  }
  Out make(NewClassTree n) {
    TypeMirror t = type(n);
    Element c = t instanceof DeclaredType ? ((DeclaredType) t).asElement() : null, m = element(n);
    boolean own = c != null && ours(c);
    String name = n.getIdentifier() instanceof ParameterizedTypeTree ? text(((ParameterizedTypeTree) n.getIdentifier()).getType()) : text(n.getIdentifier());
    int k = site(n, "call", name.substring(name.lastIndexOf('.') + 1).trim(), "new", 1, "method", 0, "of", 0), how = own ? (hasMaker((TypeElement) c) ? 1 : 0) : m instanceof ExecutableElement ? how((ExecutableElement) m) : 0;
    List<Cut> cuts = new ArrayList<>();
    more(k, "args", args(n.getArguments(), k, cuts));
    if (n.getClassBody() != null) cuts.add(new Cut(start(n.getClassBody()), end(n), under(k, () -> unnamed(n))));
    return new Out(note(own ? "rn" : "r", t, R + "c(" + k + "," + how + ")", cut(start(n), end(n), cuts)), k);
  }
  /** new int[] { 1, 2 }, new int[5], and { 1, 2 } behind int[] a = */
  Out array(NewArrayTree n, TypeMirror as) {
    TypeMirror t = as != null ? as : type(n);
    int k = site(n, "build", "list");
    List<Cut> cuts = new ArrayList<>();
    List<Integer> parts = new ArrayList<>(), sizes = new ArrayList<>();
    TypeMirror one = t instanceof ArrayType ? ((ArrayType) t).getComponentType() : null;
    if (n.getInitializers() != null) for (ExpressionTree e : n.getInitializers()) { Out o = under(k, () -> bare(e) instanceof NewArrayTree && ((NewArrayTree) bare(e)).getType() == null ? array((NewArrayTree) bare(e), one) : narrow(one) ? fixed(e) : expr(e)); parts.add(o.k); cuts.add(new Cut(start(e), end(e), o.t)); }
    for (ExpressionTree e : n.getDimensions()) { Out o = sub(k, e); sizes.add(o.k); cuts.add(new Cut(start(e), end(e), o.t)); }
    more(k, "parts", parts);
    if (!sizes.isEmpty()) more(k, "sizes", sizes);
    String text = cut(start(n), end(n), cuts);
    if (n.getType() == null) {                                 // { 1, 2 } alone is only allowed behind the name of a new variable
      String w = plainType(t);
      if (w == null) return new Out(text, k);
      text = "new " + w + text;
    }
    return new Out(note("n", t, "" + k, text), k);
  }
  static boolean narrow(TypeMirror t) { return t != null && (t.getKind() == TypeKind.BYTE || t.getKind() == TypeKind.SHORT || t.getKind() == TypeKind.CHAR || Set.of("java.lang.Byte", "java.lang.Short", "java.lang.Character").contains(full(t))); }
  /** int[], java.lang.String[][]. null: we do not write it, because of < > or because the name is not known everywhere */
  static String plainType(TypeMirror t) {
    if (t instanceof ArrayType) { String x = plainType(((ArrayType) t).getComponentType()); return x == null ? null : x + "[]"; }
    return t.getKind().isPrimitive() || full(t).startsWith("java.") && ((DeclaredType) t).getTypeArguments().isEmpty() && !t.toString().contains("@") ? t.toString() : null;
  }

  // ---- calculations

  /** "a" + b + c -> all parts of the text */
  void parts(ExpressionTree n, List<ExpressionTree> out) {
    if (n instanceof BinaryTree && n.getKind() == Tree.Kind.PLUS && isText(type(n)) && !isConstant(n)) { parts(((BinaryTree) n).getLeftOperand(), out); out.add(((BinaryTree) n).getRightOperand()); } else out.add(n);
  }
  Out two(BinaryTree n, boolean escape) {
    Tree.Kind w = n.getKind();
    ExpressionTree a = n.getLeftOperand(), b = n.getRightOperand();
    if (w == Tree.Kind.PLUS && isText(type(n))) {
      List<ExpressionTree> all = new ArrayList<>(); parts(n, all);
      int k = site(n, "text", ""); List<Cut> cuts = new ArrayList<>(); List<Integer> ids = new ArrayList<>();
      for (ExpressionTree e : all) { Out o = under(k, () -> isConstant(e) ? fixed(e) : expr(e)); ids.add(o.k); cuts.add(new Cut(start(e), end(e), o.t)); }
      more(k, "parts", ids);
      return new Out(note("e", type(n), "" + k, cut(start(n), end(n), cuts)), k);
    }
    boolean and = w == Tree.Kind.CONDITIONAL_AND, or = w == Tree.Kind.CONDITIONAL_OR, open = (and || or) && open(n);
    String sign = src.substring(skip(end(a)), start(b)).replaceAll("[\\s(]|//.*|/\\*[^]*?\\*/".replace("[^]", "[\\s\\S]"), "").replaceAll("^\\)+", "");
    int k = site(n, and ? "and" : or ? "or" : w == Tree.Kind.EQUAL_TO || w == Tree.Kind.NOT_EQUAL_TO || w.name().startsWith("LESS") || w.name().startsWith("GREATER") ? "compare" : "math", sign);
    if (!and && !or) { more(k, "types", List.of(kindOf(type(a)), kindOf(type(b)))); }
    Out x = under(k, () -> { keep = open; try { return expr(a); } finally { keep = false; } }), y = under(k, () -> { keep = open; try { return expr(b); } finally { keep = false; } });
    more(k, "parts", new int[] { x.k, y.k });
    String t = cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(a), end(a), x.t), new Cut(start(b), end(b), y.t))));
    return new Out(open && escape ? t : note("e", type(n), "" + k, t), k);
  }
  static String kindOf(TypeMirror t) { return t == null ? "" : t.getKind().isPrimitive() ? t.toString() : t instanceof DeclaredType ? ((DeclaredType) t).asElement().getSimpleName().toString() : t.getKind() == TypeKind.NULL ? "null" : "object"; }
  Out one(UnaryTree n, boolean escape) {
    boolean not = n.getKind() == Tree.Kind.LOGICAL_COMPLEMENT, open = not && open(n);
    ExpressionTree a = n.getExpression();
    int k = site(n, not ? "not" : "math", not ? "" : n.getKind() == Tree.Kind.UNARY_MINUS ? "-" : n.getKind() == Tree.Kind.UNARY_PLUS ? "+" : "~");
    Out x = under(k, () -> { keep = open; try { return expr(a); } finally { keep = false; } });
    more(k, "parts", new int[] { x.k });
    String t = cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(a), end(a), x.t))));
    return new Out(open && escape ? t : note("e", type(n), "" + k, t), k);
  }
  Out choice(ConditionalExpressionTree n) {
    ExpressionTree c = n.getCondition(), a = n.getTrueExpression(), b = n.getFalseExpression();
    int k = site(n, "choice", "");
    boolean open = open(c);
    Out t = under(k, () -> { keep = open; try { return expr(c); } finally { keep = false; } }), x = under(k, () -> fixed(a)), y = under(k, () -> fixed(b));
    more(k, "test", t.k, "parts", new int[] { x.k, y.k });
    String s = cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(c), end(c), open || t.k == 0 ? t.t : R + "t(" + t.k + "," + t.t + ")"), new Cut(start(a), end(a), x.t), new Cut(start(b), end(b), y.t))));
    boolean later = bare(a) instanceof LambdaExpressionTree || bare(b) instanceof LambdaExpressionTree || bare(a) instanceof MemberReferenceTree || bare(b) instanceof MemberReferenceTree;
    return new Out(later ? s : note("e", type(n), "" + k, s), k);
  }
  Out isA(InstanceOfTree n) {
    ExpressionTree a = n.getExpression();
    int k = site(n, "compare", "instanceof");
    Out x = sub(k, a);
    more(k, "parts", new int[] { x.k });
    String t = cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(a), end(a), x.t))));
    if (n.getPattern() == null) return new Out(note("e", type(n), "" + k, t), k);
    return new Out("(" + t + under(k, () -> bound(n.getPattern(), x.k, k, " && ")) + ")", k);
  }
  /** The names in a pattern get their values: Shop s, Point(int x, int y) */
  String bound(Tree pattern, int from, int is, String join) {
    StringBuilder b = new StringBuilder();
    List<VariableTree> all = new ArrayList<>();
    boolean whole = pattern instanceof BindingPatternTree;
    new TreeScanner<Void, Void>() { public Void visitBindingPattern(BindingPatternTree p, Void v) { all.add(p.getVariable()); return null; } }.scan(pattern, null);
    for (VariableTree v : all) {
      String name = v.getName().toString();
      if (name.isEmpty() || name.equals("_")) continue;
      int k = under(up, () -> variable(v, 0));
      more(k, "from", whole ? from : 0);
      b.append(join.isEmpty() ? "" : join).append(R).append("wt(").append(k).append(',').append(is).append(',').append(name).append(')').append(join.isEmpty() ? ";" : "");
    }
    return b.toString();
  }
  Out cast(TypeCastTree n) {
    TypeMirror t = type(n);
    ExpressionTree a = n.getExpression();
    if (!t.getKind().isPrimitive()) { Out x = bare(a) instanceof LambdaExpressionTree || bare(a) instanceof MemberReferenceTree ? expr(a) : expr(a); return new Out(cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(a), end(a), x.t)))), x.k); }
    int k = site(n, "math", "cast", "to", t.toString());
    Out x = sub(k, a);
    more(k, "parts", new int[] { x.k }, "types", List.of(kindOf(type(a))));
    return new Out(note("e", t, "" + k, cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(a), end(a), x.t))))), k);
  }

  // ---------------------------------------------------------------- giving values

  /** A new variable. Gives the number of the place of its name */
  int variable(VariableTree v, int from) {
    String name = v.getName().toString();
    int at = nameOf(v);
    Var x = new Var(name, fn, fn != null && !fn.rounds.isEmpty() ? fn.rounds.peek().loop : 0);
    vars.put(element(v), x);
    int k = site(at, at + name.length(), "name", name, map("set", 1, "from", from, "scope", "l", "owner", fn == null ? 0 : fn.site));
    named(k, name, -1);
    return k;
  }
  static void named(int k, String name, int home) { info.append("name\t").append(k).append('\t').append(name).append('\t').append(home).append('\n'); }

  /** x = …, obj.a = …, a[i] = …   Gives [new text, the place of the value] */
  Out assign(AssignmentTree n) {
    ExpressionTree left = bare(n.getVariable()), right = n.getExpression();
    TypeMirror t = type(left);
    Out v = narrow(t) ? fixed(right) : expr(right);
    Cut value = new Cut(start(right), end(right), v.t);
    Element e = left instanceof ArrayAccessTree ? null : element(left);
    if (left instanceof ArrayAccessTree) {
      int k = site(left, "item", "", "set", 1, "from", v.k);
      String at = index((ArrayAccessTree) left, k, 0);
      return new Out(note("qi", t, "" + k, cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(left), end(left), at), value)))), v.k);
    }
    if (!(e instanceof VariableElement)) return new Out(cut(start(n), end(n), new ArrayList<>(List.of(value))), v.k);
    boolean field = e.getKind() == ElementKind.FIELD;
    String name = e.getSimpleName().toString(), whole = cut(start(n), end(n), new ArrayList<>(List.of(value)));
    if (!field || isStatic(e)) { int k = target(left, (VariableElement) e, v.k); return new Out(k == 0 ? whole : note("w", t, "" + k, whole), v.k); }
    int k = site(left, "attr", name, "set", 1, "from", v.k);
    ExpressionTree of = left instanceof MemberSelectTree ? bare(((MemberSelectTree) left).getExpression()) : null;
    if (of == null || isWord(of, "this")) {
      String self = selfFor(e);
      more(k, "of", under(k, () -> thisSite(left, true)));
      return new Out(self == null ? whole : note("qt", t, k + "," + self + ",\"" + name + "\"", whole), v.k);
    }
    ExpressionTree on = ((MemberSelectTree) left).getExpression();
    Out o = sub(k, on);
    more(k, "of", o.k);
    if (isWord(of, "super")) return new Out(whole, v.k);
    return new Out(note("q", t, k + ",\"" + name + "\"", cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(on), end(on), R + "o(0," + o.t + ")"), value)))), v.k);
  }
  /** The place of a variable that gets a value. 0: we do not know this variable */
  int target(ExpressionTree left, VariableElement e, int from) {
    if (e.getKind() == ElementKind.FIELD) {
      if (!ours(e.getEnclosingElement())) return 0;
      int k = site(left, "name", shown(e), "set", 1, "from", from, "scope", "g", "home", fileOf(e.getEnclosingElement()));
      named(k, shown(e), fileOf(e.getEnclosingElement()));
      return k;
    }
    Var v = vars.get(e);
    if (v == null) return 0;
    Map<String, Object> m = whose(v); m.put("set", 1); m.put("from", from);
    int k = site(start(left), end(left), "name", v.shown, m);
    named(k, v.shown, -1);
    return k;
  }

  Out change(CompoundAssignmentTree n) {
    String sign = src.substring(skip(end(n.getVariable())), src.indexOf('=', skip(end(n.getVariable()))));
    if (sign.isEmpty()) sign = n.getKind().name();
    return update(n, bare(n.getVariable()), n.getExpression(), sign.trim());
  }
  Out step(UnaryTree n) { return update(n, bare(n.getExpression()), null, n.getKind().name().endsWith("INCREMENT") ? "+" : "-"); }
  /** x += …, x++. The numbers of the three places follow each other: the new value, the calculation, the old value */
  Out update(ExpressionTree n, ExpressionTree left, ExpressionTree right, String sign) {
    TypeMirror t = type(left);
    boolean item = left instanceof ArrayAccessTree, text = isText(t);
    Element e = item ? null : element(left);
    boolean field = !item && e instanceof VariableElement && e.getKind() == ElementKind.FIELD && !isStatic(e);
    if (!item && !(e instanceof VariableElement)) return other(n);
    String name = item ? "" : e.getSimpleName().toString();
    int k = item ? site(left, "item", "", "set", 1) : field ? site(left, "attr", name, "set", 1) : target(left, (VariableElement) e, 0);
    if (k == 0) return other(n);
    if (k != next - 1) throw new IllegalStateException();
    int m = site(n, text ? "text" : "math", text ? "" : sign, "augment", 1), old = under(m, () -> item ? site(left, "item", "") : field ? site(left, "attr", name) : site(left, "name", byId.get(k).name));
    if (!item && !field) for (String q : List.of("scope", "owner", "loop", "home")) if (byId.get(k).more.containsKey(q)) more(old, q, byId.get(k).more.get(q));
    nullable(old, t, why(left));
    Out v = right != null ? sub(m, right) : new Out("", under(m, () -> { boolean post = n.getKind().name().startsWith("POSTFIX"); return site(post ? end(n) - 2 : start(n), post ? end(n) : start(n) + 2, "const", "", map("value", "i1")); }));
    more(m, "parts", new int[] { old, v.k }, "types", List.of(kindOf(t), right == null ? "int" : kindOf(type(right))));
    more(k, "from", m);
    int result = right == null && n.getKind().name().startsWith("POSTFIX") ? old : m;
    List<Cut> cuts = new ArrayList<>();
    if (right != null) cuts.add(new Cut(start(right), end(right), v.t));
    if (item) { cuts.add(new Cut(start(left), end(left), index((ArrayAccessTree) left, k, old))); return new Out(note("ui", t, "" + k, cut(start(n), end(n), cuts)), result); }
    String again = text(left).replaceAll("//.*", "").replaceAll("\\s+", " "), self = field ? selfFor(e) : null;
    ExpressionTree of = left instanceof MemberSelectTree ? bare(((MemberSelectTree) left).getExpression()) : null;
    if (!field) return new Out(note("u", t, k + "," + again, cut(start(n), end(n), cuts) + "," + again), result);
    if (of == null || isWord(of, "this")) {
      int self_ = under(k, () -> thisSite(left, true)); more(k, "of", self_); more(old, "of", self_);
      return self == null ? other(n) : new Out(note("ut", t, k + "," + self + ",\"" + name + "\"," + again, cut(start(n), end(n), cuts) + "," + again), result);
    }
    ExpressionTree on = ((MemberSelectTree) left).getExpression();
    Out o = sub(k, on);
    more(k, "of", o.k); more(old, "of", o.k);
    cuts.add(new Cut(start(on), end(on), R + "oo(" + old + ",\"" + name + "\"," + o.t + ")"));
    return new Out(note("uq", t, k + ",\"" + name + "\"", cut(start(n), end(n), cuts)), result);
  }

  // ---------------------------------------------------------------- functions

  int levelOf(int from) { return levels.getOrDefault(path + ":" + from, 0); }
  /** Was this function made in a loop? Then it belongs to one round, and sees the variables of this round */
  int round() { if (fn == null || fn.rounds.isEmpty()) return 0; fn.rounds.peek().mark = true; return fn.rounds.peek().loop; }
  String open(int k, int mark, String values) { return "final _cj_.Call _cj_m" + k + "=" + R + "in(" + k + "," + outer() + "," + (mark == 0 ? "0" : "_cj_i" + mark) + ",new Object[]{" + values + "});"; }
  String outer() { return fn == null || !cls.outerCalls && fn != cls.fn && !fn.lambda ? "null" : fn.late ? "null" : fn.me; }
  static String close(String me) { return "catch(final Throwable _cj_e){" + R + "xx(_cj_e," + me + ");throw _cj_e;}finally{" + R + "out(" + me + ");}"; }
  <T> T inside(Fn f, Supplier<T> g) { Fn old = fn; int u = up; boolean q = quiet, k = keep, x = fixed; String l = label; fn = f; up = f.site; quiet = f.level > 0; keep = fixed = false; label = null; try { return g.get(); } finally { fn = old; up = u; quiet = q; keep = k; fixed = x; label = l; } }

  Out lambda(LambdaExpressionTree n) {
    if (fn != null && fn.level > 0) return new Out(text(n), 0);
    Tree body = n.getBody();
    boolean short_ = body instanceof ExpressionTree;
    List<String> params = new ArrayList<>();
    for (VariableTree v : n.getParameters()) params.add(v.getName().toString());
    int mark = round(), k = site(n, "function", "lambda", "params", params, "class_", "");
    if (short_) more(k, "lambda_", 1);
    String start = open(k, mark, String.join(",", params)), me = "_cj_m" + k;
    info.append("function\t").append(k).append('\t').append(String.join(",", params)).append('\n');
    Fn f = new Fn(); f.site = k; f.up = fn; f.lambda = true; f.hasThis = home() != null && home().hasThis; f.me = me; f.gives = givenBack(n);
    String t = inside(f, () -> {
      for (VariableTree v : n.getParameters()) vars.put(element(v), new Var(v.getName().toString(), f, 0));
      if (!short_) return start + "try" + block((BlockTree) body, "") + close(me);
      ExpressionTree e = (ExpressionTree) body;
      if (f.gives == null || f.gives.getKind() == TypeKind.VOID) { String[] s = loose(e, up); return start + "try{" + s[0] + s[1] + ";" + s[2] + "}" + close(me); }
      Out o = narrow(f.gives) ? fixed(e) : expr(e);
      return start + "try{return " + giveBack(e, o, f.gives) + ";}" + close(me);
    });
    return new Out(src.substring(start(n), start(body)) + "{" + t + "}", k);
  }
  /** What does this small function have to give back? */
  static TypeMirror givenBack(LambdaExpressionTree n) {
    TypeMirror t = type(n);
    if (!(t instanceof DeclaredType)) return t instanceof IntersectionType ? null : null;
    for (Element m : elements.getAllMembers((TypeElement) ((DeclaredType) t).asElement())) if (m.getKind() == ElementKind.METHOD && m.getModifiers().contains(Modifier.ABSTRACT) && !isOfObject((ExecutableElement) m)) {
      try { return ((ExecutableType) types.asMemberOf((DeclaredType) t, m)).getReturnType(); } catch (IllegalArgumentException e) { return ((ExecutableElement) m).getReturnType(); }
    }
    return null;
  }
  static boolean isOfObject(ExecutableElement m) { for (Element o : elements.getTypeElement("java.lang.Object").getEnclosedElements()) if (o instanceof ExecutableElement && o.getSimpleName().equals(m.getSimpleName()) && ((ExecutableElement) o).getParameters().size() == m.getParameters().size()) return true; return false; }
  String giveBack(ExpressionTree e, Out o, TypeMirror gives) {
    if (bare(e) instanceof LambdaExpressionTree || bare(e) instanceof MemberReferenceTree) return o.t;
    TypeMirror t = type(e);
    if (bare(e).getKind() == Tree.Kind.NULL_LITERAL) return R + "b(" + o.k + "," + o.t + ")";
    if (narrow(gives) && isConstant(e) && letter(gives).length() + letter(t).length() > 0) { TypeMirror p = gives.getKind().isPrimitive() ? gives : types.unboxedType(gives); return R + "b" + letter(p) + "(" + o.k + ",(" + p + ")(" + o.t + "))"; }
    return note("b", t, "" + o.k, o.t);
  }

  String method(MethodTree n, String name, boolean record) {
    boolean maker = n.getReturnType() == null, compact = maker && record && src.charAt(skip(nameAt(start(n), n.getName().contentEquals("<init>") ? cls.type.getSimpleName().toString() : n.getName().toString()) + (n.getName().contentEquals("<init>") ? cls.type.getSimpleName() : n.getName()).length())) == '{';
    int level = levelOf(start(n));
    functions.add(new int[] { lineOf(start(n)), lineOf(end(n)), start(n) });
    if (n.getBody() == null || level > 2) return text(n);
    Element e = element(n);
    boolean fixed = e != null && isStatic(e);
    BlockTree body = n.getBody();
    List<StatementTree> list = new ArrayList<>();
    for (StatementTree s : body.getStatements()) if (real(s)) list.add(s);
    MethodInvocationTree above = maker && !list.isEmpty() ? above(list.get(0)) : null;
    ExpressionTree first = above != null && !above.getArguments().isEmpty() ? above.getArguments().get(0) : null;
    boolean early = first != null && level == 0 && !(bare(first) instanceof LambdaExpressionTree) && !(bare(first) instanceof MemberReferenceTree) && bare(first).getKind() != Tree.Kind.NULL_LITERAL && known(type(first));      // super(name): the function begins before this line
    List<String> own = new ArrayList<>(), params = new ArrayList<>();
    for (VariableTree v : n.getParameters()) own.add(v.getName().toString());
    boolean self = !fixed && !early && !compact;
    if (self) params.add("this");
    params.addAll(own);
    boolean many = !n.getParameters().isEmpty() && e instanceof ExecutableElement && ((ExecutableElement) e).isVarArgs();
    if (many) params.set(params.size() - 1, "..." + params.get(params.size() - 1));
    int k = site(n, "function", name, "params", params, "class_", fixed ? "" : cls.name);
    if (maker) more(k, "maker", 1);
    List<String> values = new ArrayList<>(own); if (self) values.add(0, "this");
    info.append("function\t").append(k).append('\t').append(String.join(",", values)).append('\n');
    Fn f = new Fn(); f.site = k; f.up = fn; f.level = level; f.hasThis = !fixed; f.me = "_cj_m" + k; f.gives = e instanceof ExecutableElement ? ((ExecutableElement) e).getReturnType() : null;
    String outer = cls.outerCalls ? outer() : "null", made = cls.unnamed ? "getClass()" : cls.type.getSimpleName() + ".class";
    return inside(f, () -> {
      for (VariableTree v : n.getParameters()) vars.put(element(v), new Var(v.getName().toString(), f, 0));
      List<Cut> cuts = new ArrayList<>();
      int from = start(body) + 1;
      String begin;
      if (above != null) {
        from = end(list.get(0)); list.remove(0);
        if (early) {
          f.hasThis = false; f.late = true;
          int line = line(above, "line", "expr"), c = under(line, () -> site(above, "call", text(above.getMethodSelect()), "method", 0, "of", 0, "above", 1));
          List<Cut> a = new ArrayList<>();
          more(c, "args", args(above.getArguments(), c, a)); more(line, "value", c);
          Element m = element(above.getMethodSelect());
          int how = m instanceof ExecutableElement ? how((ExecutableElement) m) : 0;
          Cut old = a.stream().filter(q -> q.from == start(first)).findFirst().get();
          a.remove(old);
          a.add(new Cut(old.from, old.to, note("y", type(first), R + "before(" + k + "," + line + "," + c + "," + how + ",new Object[]{" + String.join(",", own) + "})", old.t)));
          cuts.add(new Cut(start(above), end(above), cut(start(above), end(above), a)));
          int t = site(nameAt(start(n), cls.name.isEmpty() ? "" : cls.type.getSimpleName().toString()), start(body), "name", "this", map("set", 1, "from", 0, "scope", "l", "owner", k));
          named(t, "this", -1);
          f.hasThis = true; f.late = false;
          begin = "final _cj_.Call " + f.me + "=" + R + "after(" + c + "," + t + ",this," + made + ");";
        } else begin = "";
      } else begin = "";
      if (begin.isEmpty()) begin = maker && !compact ? "final _cj_.Call " + f.me + "=" + R + "inc(" + k + "," + outer + ",this," + made + ",new Object[]{" + String.join(",", values) + "});" : "final _cj_.Call " + f.me + "=" + R + "in(" + k + "," + outer + ",0,new Object[]{" + String.join(",", values) + "});";
      if (level < 2) cuts.addAll(list(list));
      cuts.add(new Cut(from, from, begin + "try{"));
      cuts.add(new Cut(end(body) - 1, end(body), "}" + close(f.me) + "}"));
      return cut(start(n), end(n), cuts);
    });
  }
  /** super(…) or this(…) */
  MethodInvocationTree above(StatementTree s) {
    if (!(s instanceof ExpressionStatementTree) || !(bare(((ExpressionStatementTree) s).getExpression()) instanceof MethodInvocationTree)) return null;
    MethodInvocationTree m = (MethodInvocationTree) bare(((ExpressionStatementTree) s).getExpression());
    ExpressionTree f = m.getMethodSelect();
    return isWord(f, "super") || isWord(f, "this") || f instanceof MemberSelectTree && ((MemberSelectTree) f).getIdentifier().contentEquals("super") ? m : null;
  }

  // ---------------------------------------------------------------- classes

  String unnamed(NewClassTree n) { return cls(n.getClassBody(), text(n.getIdentifier()).replaceAll("<[\\s\\S]*", "").trim()); }
  String cls(ClassTree n, String as) { return cls(n, as, start(n), end(n)); }
  /** The text of a class, from its beginning to its end */
  String cls(ClassTree n, String as, int begin, int stop) {
    Element e = element(n);
    if (!(e instanceof TypeElement)) return src.substring(begin, stop);
    Cls c = new Cls(); c.up = cls; c.type = (TypeElement) e; c.unnamed = n.getSimpleName().length() == 0; c.name = c.unnamed ? as : n.getSimpleName().toString();
    Tree.Kind kind = n.getKind();
    boolean record = kind.name().equals("RECORD"), inter = kind == Tree.Kind.INTERFACE || kind == Tree.Kind.ANNOTATION_TYPE, isEnum = kind == Tree.Kind.ENUM;
    c.outerCalls = fn != null && !record && !inter && !isEnum; c.fn = fn;       // a class inside a function sees the variables of this function
    boolean maker = false;
    for (Tree m : n.getMembers()) if (m instanceof MethodTree && ((MethodTree) m).getReturnType() == null && real(m) && real(((MethodTree) m).getBody())) maker = true;
    c.site = site(begin, stop, "class", c.name, map("ctor", maker ? 1 : 0, "base", real(n.getExtendsClause()) ? text(n.getExtendsClause()) : ""));
    if (record) more(c.site, "record", 1);
    int body = c.unnamed ? find('{', begin) : bodyOf(n);
    List<Cut> cuts = new ArrayList<>();
    Cls old = cls; Fn f = fn; int u = up;
    cls = c; up = c.site;
    try {
      List<Tree> members = new ArrayList<>();
      for (Tree m : n.getMembers()) if (real(m) && start(m) > body) members.add(m);
      boolean runs = false; int from = body + 1;
      for (Tree m : members) {
        if (m instanceof VariableTree && isEnumConstant((VariableTree) m)) { from = Math.max(from, end(m)); continue; }
        if (m instanceof BlockTree && ((BlockTree) m).isStatic()) runs = true;
        if (m instanceof VariableTree && ((VariableTree) m).getInitializer() != null && ((VariableTree) m).getModifiers().getFlags().contains(Modifier.STATIC) && !isConstant(((VariableTree) m).getInitializer())) runs = true;
      }
      Fn once = null;                                          // the static part of a class: it runs once, the first time that somebody needs the class
      if (runs && !inter && levelOf(-begin) == 0) {
        int k = site(begin, stop, "function", c.name + " (static part)", map("params", List.of(), "class_", "", "once", 1));
        info.append("function\t").append(k).append("\t\n");
        once = new Fn(); once.site = k; once.me = "_cj_c" + k; once.up = null;
        if (isEnum) from = find(';', from) + 1;
        cuts.add(new Cut(from, from, "static final _cj_.Call _cj_c" + k + "=" + R + "in(" + k + ",null,0,new Object[0]);"));
        cuts.add(new Cut(stop - 1, stop - 1, "static{" + R + "out(_cj_c" + k + ");}"));
        functions.add(new int[] { lineOf(begin), lineOf(stop), -begin });
      }
      for (int i = 0; i < members.size(); i++) {
        Tree m = members.get(i);
        if (m instanceof MethodTree) { String name = ((MethodTree) m).getReturnType() == null ? "constructor" : ((MethodTree) m).getName().toString(); boolean plain = element(m) != null && isStatic(element(m)) && binary(c.type).equals(mainClass); cuts.add(new Cut(start(m), end(m), method((MethodTree) m, plain ? name : c.name + "." + name, record))); continue; }
        if (m instanceof ClassTree) { Fn g = fn; cuts.add(new Cut(start(m), end(m), cls((ClassTree) m, ""))); fn = g; continue; }
        if (m instanceof BlockTree) {
          BlockTree b = (BlockTree) m;
          if (b.isStatic() && once != null) { Fn g = once; int at = find('{', start(b)); cuts.add(new Cut(at, end(b), inside(g, () -> block(b, "")))); }
          continue;
        }
        if (!(m instanceof VariableTree)) continue;
        List<VariableTree> group = new ArrayList<>(List.of((VariableTree) m));
        while (i + 1 < members.size() && members.get(i + 1) instanceof VariableTree && start(members.get(i + 1)) == start(m)) group.add((VariableTree) members.get(++i));
        for (VariableTree v : group) field(v, group, once, cuts, inter);
      }
    } finally { cls = old; fn = f; up = u; }
    return cut(begin, stop, cuts);
  }
  int bodyOf(ClassTree n) { int at = nameAt(start(n), n.getSimpleName().toString()) + n.getSimpleName().length(); for (Tree t : n.getTypeParameters()) at = Math.max(at, end(t)); if (n.getExtendsClause() != null) at = Math.max(at, end(n.getExtendsClause())); for (Tree t : n.getImplementsClause()) at = Math.max(at, end(t)); if (n.getKind().name().equals("RECORD")) for (Tree t : n.getMembers()) if (t instanceof VariableTree && real(t) && !((VariableTree) t).getModifiers().getFlags().contains(Modifier.STATIC)) at = Math.max(at, end(t)); return find('{', at); }
  boolean isEnumConstant(VariableTree v) { Element e = element(v); return e != null && e.getKind() == ElementKind.ENUM_CONSTANT; }

  /** A variable of a class. One of an object gets its value when the object is made: R looks at it then */
  void field(VariableTree v, List<VariableTree> group, Fn once, List<Cut> cuts, boolean inter) {
    Element e = element(v);
    if (!(e instanceof VariableElement)) return;
    String name = v.getName().toString();
    ExpressionTree x = v.getInitializer();
    if (e.getKind() == ElementKind.ENUM_CONSTANT) {
      if (!(x instanceof NewClassTree)) return;
      NewClassTree c = (NewClassTree) x;
      ExpressionTree first = null;
      for (ExpressionTree a : c.getArguments()) if (first == null && bare(a).getKind() != Tree.Kind.NULL_LITERAL && !(bare(a) instanceof LambdaExpressionTree) && !(bare(a) instanceof MemberReferenceTree) && known(type(a))) first = a;
      if (first != null && hasMaker(cls.type) && levelOf(start(first)) == 0) {       // LARGE(5): this line calls the constructor
        int at = nameOf(v), stop = end(c.getArguments().get(c.getArguments().size() - 1)) + 1, k = site(at, stop, "call", cls.name, map("new", 1, "method", 0, "of", 0, "constant", name));
        List<Cut> args = new ArrayList<>();
        ExpressionTree one = first;
        more(k, "args", args(c.getArguments(), k, args));
        Cut old = args.stream().filter(q -> q.from == start(one)).findFirst().orElse(null);
        if (old != null) args.remove(old);
        args.add(new Cut(start(one), end(one), note("y", type(one), R + "c(" + k + ",1)", old != null ? old.t : text(one))));
        cuts.addAll(args);
      }
      if (c.getClassBody() != null) { int from = nameOf(v) + name.length(); for (ExpressionTree a : c.getArguments()) from = Math.max(from, end(a)); from = find('{', from); cuts.add(new Cut(from, end(v), cls(c.getClassBody(), name, from, end(v)))); }
      return;
    }
    int at = nameOf(v);
    if (!isStatic(e)) {
      int k = site(at, at + name.length(), "attr", name, map("set", 1, "field", 1));
      int from = under(k, () -> x == null ? site(at, at + name.length(), "const", "", map("value", nothing(e.asType()))) : isConstant(x) ? site(x, "const", "", "value", valueWord(constant(x))) : 0);
      more(k, "from", from);
      if (x == null) more(k, "empty", 1);
      info.append("field\t").append(binary(cls.type)).append('\t').append(name).append('\t').append(k).append('\n');
      if (x != null && !isConstant(x)) { boolean q = quiet; Fn f = fn; quiet = true; if (cls.fn == null) fn = null; try { cuts.add(new Cut(start(x), end(x), plain(x))); } finally { quiet = q; fn = f; } }
      return;
    }
    String shown = shown((VariableElement) e);
    if (x == null || isConstant(x)) {
      int k = site(at, at + name.length(), "name", shown, map("set", 1, "scope", "g", "home", file)), from = under(k, () -> x != null ? site(x, "const", "", "value", valueWord(constant(x))) : site(at, at + name.length(), "const", "", map("value", nothing(e.asType()))));
      more(k, "from", from);
      if (x == null) more(k, "empty", 1);
      info.append("start\t").append(file).append('\t').append(shown).append('\t').append(x != null ? valueWord(constant(x)) : nothing(e.asType())).append('\t').append(k).append('\n');
      return;
    }
    if (once == null) { int k = site(at, at + name.length(), "name", shown, map("set", 1, "from", 0, "scope", "g", "home", file)); named(k, shown, file); if (!(bare(x) instanceof NewArrayTree) && !(bare(x) instanceof LambdaExpressionTree) && !(bare(x) instanceof MemberReferenceTree)) cuts.add(new Cut(start(x), end(x), note("w", known(type(x)) && letter(type(x)).equals(letter(e.asType())) ? type(x) : null, "" + k, plain(x)))); return; }
    inside(once, () -> {
      int line = line(v, "line", "assign");
      Out o = under(line, () -> value(x, e.asType()));
      more(line, "value", o.k);
      int k = under(line, () -> site(at, at + name.length(), "name", shown, map("set", 1, "from", o.k, "scope", "g", "home", file)));
      named(k, shown, file);
      cuts.add(new Cut(start(x), end(x), inline(x, e.asType(), R + "sw(" + line + "," + k + ")", o.t)));
      return null;
    });
  }
  /** What Java puts into a field that gets no value */
  static String nothing(TypeMirror t) { switch (t.getKind()) { case BOOLEAN: return "F"; case DOUBLE: case FLOAT: return "f0.0"; case CHAR: return "r\"'\\\\0'\""; case INT: case LONG: case SHORT: case BYTE: return "i0"; default: return "n"; } }

  /** The value of a new variable */
  Out value(ExpressionTree x, TypeMirror t) { return x instanceof NewArrayTree && ((NewArrayTree) x).getType() == null ? array((NewArrayTree) x, t) : narrow(t) ? fixed(x) : expr(x); }
  /** int i = R.w(k, 0): the note stands around the value */
  String inline(ExpressionTree x, TypeMirror t, String k, String value) {
    ExpressionTree b = bare(x);
    if (b instanceof LambdaExpressionTree || b instanceof MemberReferenceTree || b instanceof NewArrayTree && value.startsWith("{")) return value;
    if (t.getKind().isPrimitive()) return R + "w" + letter(t) + "(" + k + "," + (narrow(t) && isConstant(x) ? "(" + t + ")(" + value + ")" : value) + ")";
    if (BOXES.contains(full(t)) && !BOXES.contains(full(type(x))) && b.getKind() != Tree.Kind.NULL_LITERAL) return value;
    return R + "w(" + k + "," + value + ")";
  }

  // ---------------------------------------------------------------- lines: [before, new text, after]

  /** The lines between { } */
  String block(BlockTree n, String first) {
    if (fn != null && fn.level > 1) return text(n);
    List<StatementTree> list = new ArrayList<>();
    for (StatementTree s : n.getStatements()) if (real(s)) list.add(s);
    List<Cut> cuts = list(list);
    int from = find('{', start(n)) + 1;
    return "{" + first + cut(from, end(n) - 1, cuts) + "}";
  }
  List<Cut> list(List<? extends StatementTree> all) {
    List<Cut> out = new ArrayList<>();
    for (int i = 0; i < all.size(); i++) {
      StatementTree s = all.get(i);
      if (!real(s)) continue;
      if (s instanceof VariableTree) {                         // int a = 1, b = 2;
        List<VariableTree> group = new ArrayList<>(List.of((VariableTree) s));
        while (i + 1 < all.size() && all.get(i + 1) instanceof VariableTree && start(all.get(i + 1)) == start(s)) group.add((VariableTree) all.get(++i));
        out.add(new Cut(start(s), end(group.get(group.size() - 1)), String.join("", declare(group)))); continue;
      }
      out.add(new Cut(start(s), end(s), String.join("", stmt(s))));
    }
    return out;
  }
  String step(int k) { return R + "s(" + k + ");"; }
  static String[] three(String a, String b, String c) { return new String[] { a, b, c }; }

  /** The lines that belong to an if or a loop, always between { }. first: the notes at their beginning */
  String body(StatementTree n, String first, int loop) {
    Round r = loop == 0 ? null : new Round(loop);
    if (r != null) fn.rounds.push(r);
    try {
      String t = n instanceof BlockTree ? block((BlockTree) n, "\0") : "{\0" + (real(n) ? String.join("", n instanceof VariableTree ? declare(List.of((VariableTree) n)) : stmt(n)) : text(n)) + "}";
      return t.replaceFirst("\0", java.util.regex.Matcher.quoteReplacement(first + (r != null && r.mark ? "final int _cj_i" + loop + "=" + R + "mark();" : "")));
    } finally { if (r != null) fn.rounds.pop(); }
  }
  String branch(StatementTree n, int k, String name, String first, int loop) { int b = under(k, () -> site(n, "branch", name)); return under(b, () -> body(n, first, loop)); }
  <T> T inLoop(int k, Supplier<T> f) { fn.loops.push(new Loop(k, label)); label = null; try { return f.get(); } finally { fn.loops.pop(); } }

  String[] stmt(StatementTree n) {
    switch (n.getKind()) {
      case BLOCK: return three("", body(n, "", 0), "");
      case EXPRESSION_STATEMENT: return alone((ExpressionStatementTree) n);
      case VARIABLE: return declare(List.of((VariableTree) n));
      case RETURN: {
        ExpressionTree e = ((ReturnTree) n).getExpression();
        int k = line(n, "line", "return");
        if (e == null) return three(step(k), text(n), "");
        Out o = under(k, () -> narrow(fn.gives) ? fixed(e) : expr(e));
        more(k, "value", o.k);
        return three(step(k), cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(e), end(e), quiet ? o.t : giveBack(e, o, fn.gives))))), "");
      }
      case THROW: { ExpressionTree e = ((ThrowTree) n).getExpression(); int k = line(n, "line", "raise"); Out o = sub(k, e); more(k, "value", o.k); return three(step(k), cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(e), end(e), o.t)))), ""); }
      case BREAK: {
        int k = line(n, "line", "break"); Name to = ((BreakTree) n).getLabel(); Loop l = null;
        for (Loop q : fn.loops) if (to == null ? true : to.contentEquals(String.valueOf(q.label))) { l = q; break; }
        return three(step(k) + (l != null && l.site != 0 ? R + "br(" + l.site + ");" : ""), text(n), "");
      }
      case CONTINUE: return three(step(line(n, "line", "continue")), text(n), "");
      case IF: return branches((IfTree) n);
      case WHILE_LOOP: { WhileLoopTree w = (WhileLoopTree) n; return loop(n, w.getCondition(), w.getStatement(), false); }
      case DO_WHILE_LOOP: { DoWhileLoopTree w = (DoWhileLoopTree) n; return loop(n, w.getCondition(), w.getStatement(), true); }
      case FOR_LOOP: return rounds((ForLoopTree) n);
      case ENHANCED_FOR_LOOP: return each((EnhancedForLoopTree) n);
      case LABELED_STATEMENT: {
        LabeledStatementTree l = (LabeledStatementTree) n; StatementTree s = l.getStatement();
        boolean loop = s.getKind().name().endsWith("LOOP");
        if (loop) label = l.getLabel().toString(); else fn.loops.push(new Loop(0, l.getLabel().toString()));
        try { String[] q = stmt(s); return three(q[0], src.substring(start(n), start(s)) + q[1], q[2]); } finally { label = null; if (!loop) fn.loops.pop(); }
      }
      case SWITCH: return cases((SwitchTree) n);
      case TRY: return attempt((TryTree) n);
      case SYNCHRONIZED: { SynchronizedTree s = (SynchronizedTree) n; int k = line(n, "line", "expr"); Out o = sub(k, s.getExpression()); more(k, "value", o.k); return three(step(k), cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(s.getExpression()), end(s.getExpression()), o.t), new Cut(start(s.getBlock()), end(s.getBlock()), body(s.getBlock(), "", 0))))), ""); }
      case ASSERT: {
        AssertTree a = (AssertTree) n; int k = line(n, "line", "assert"); boolean open = open(a.getCondition());
        Out o = under(k, () -> { keep = open; try { return expr(a.getCondition()); } finally { keep = false; } });
        more(k, "test", o.k, "value", o.k);
        return three(step(k), cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(a.getCondition()), end(a.getCondition()), open || quiet ? o.t : R + "t(" + k + "," + o.t + ")")))), "");
      }
      case CLASS: case ENUM: case INTERFACE: return three("", fn.level > 0 ? text(n) : cls((ClassTree) n, ""), "");
      case EMPTY_STATEMENT: return three("", text(n), "");
      default:
    }
    if (n instanceof ClassTree) return three("", fn.level > 0 ? text(n) : cls((ClassTree) n, ""), "");
    if (n.getKind().name().equals("YIELD")) return yield_((YieldTree) n);
    return three(step(line(n, "line", "expr")), text(n), "");
  }

  /** x = 1; x++; add(3); */
  String[] alone(ExpressionStatementTree n) {
    ExpressionTree e = bare(n.getExpression());
    boolean plain = e instanceof AssignmentTree, more = e instanceof CompoundAssignmentTree || e instanceof UnaryTree;
    int k = line(n, "line", plain ? "assign" : more ? "augment" : "expr");
    if (more) more(k, "sign", (e instanceof UnaryTree ? e.getKind().name().endsWith("INCREMENT") ? "+=" : "-=" : src.substring(skip(end(((CompoundAssignmentTree) e).getVariable())), src.indexOf('=', skip(end(((CompoundAssignmentTree) e).getVariable()))) + 1)));
    String[] t = loose(n.getExpression(), k);
    return three(step(k) + t[0], cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(n.getExpression()), end(n.getExpression()), t[1])))), t[2]);
  }
  /** Something that is done, and nobody uses what it gives back: [before, new text, after] */
  String[] loose(ExpressionTree n, int k) {
    ExpressionTree e = bare(n);
    if (quiet) return three("", plain(n), "");
    Out o = under(k, () -> e instanceof AssignmentTree ? assign((AssignmentTree) e) : expr(e));
    if (byId.get(k).kind.equals("line")) more(k, "value", e instanceof UnaryTree ? byId.get(o.k).up == k ? o.k : byId.get(o.k).up : o.k);
    String t = o.t;
    while (t.startsWith("((java.lang.") && t.endsWith(")")) t = t.substring(t.indexOf(')') + 1, t.length() - 1);        // (Integer) x; alone is not a line
    return three(o.before, t, o.after);
  }
  /** int a = 1, b; */
  String[] declare(List<VariableTree> group) {
    boolean empty = group.stream().allMatch(v -> v.getInitializer() == null);
    int first = start(group.get(0)), last = end(group.get(group.size() - 1));
    if (empty) { for (VariableTree v : group) variableOnly(v); return three("", src.substring(first, last), ""); }
    int k = site(first, last, "line", "assign", map());
    info.append("line\t").append(k).append('\t').append(file).append('\t').append(lineOf(first)).append('\t').append(lineOf(last)).append('\n');
    List<Cut> cuts = new ArrayList<>(); StringBuilder after = new StringBuilder();
    under(k, () -> { declarators(group, k, cuts, after, group.size() > 1); return null; });
    return three(step(k), cut(first, last, cuts), after.toString());
  }
  void variableOnly(VariableTree v) { vars.put(element(v), new Var(v.getName().toString(), fn, fn.rounds.isEmpty() ? 0 : fn.rounds.peek().loop)); }
  void declarators(List<VariableTree> group, int k, List<Cut> cuts, StringBuilder after, boolean inline) {
    for (VariableTree v : group) {
      ExpressionTree x = v.getInitializer();
      if (x == null) { variableOnly(v); continue; }
      Element e = element(v);
      TypeMirror t = e.asType();
      Out o = value(x, t);
      if (quiet) { variableOnly(v); cuts.add(new Cut(start(x), end(x), o.t)); continue; }
      int w = variable(v, o.k);
      if (group.size() == 1) more(k, "value", o.k); else if (!byId.get(k).more.containsKey("value")) more(k, "value", o.k);
      if (inline) { String s = inline(x, t, "" + w, o.t); cuts.add(new Cut(start(x), end(x), s)); if (s.equals(o.t) && after != null) after.append(R).append("w(").append(w).append(',').append(v.getName()).append(");"); } else {
        cuts.add(new Cut(start(x), end(x), o.t));
        after.append(R).append("w").append(letter(t)).append("(").append(w).append(',').append(v.getName()).append(");");
      }
    }
  }

  /** The question of an if or a loop: [what stands before the line, the question] */
  String[] test(ExpressionTree n, int k, boolean loop) {
    ExpressionTree c = n instanceof ParenthesizedTree ? ((ParenthesizedTree) n).getExpression() : n;
    boolean open = quiet || open(c);
    Out o = under(k, () -> { keep = open; try { return expr(c); } finally { keep = false; } });
    more(k, "test", o.k);
    String t = open ? loop ? R + "p1(" + k + ")&&(" + o.t + ")" : o.t : R + "t(" + (loop ? R + "si(" + k + ")" : "" + k) + "," + o.t + ")";
    return new String[] { open ? R + "p(" + k + ");" : step(k), n == c ? t : cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(c), end(c), t)))), open ? R + "yes(" + k + ");" : "", open ? R + "no(" + k + ");" : "" };
  }
  String[] branches(IfTree n) {
    int k = line(n, "if", "");
    boolean always = constant(n.getCondition()) instanceof Boolean;        // if (true): the compiler must still see that this is always so
    if (always) under(k, () -> { more(k, "test", site(n.getCondition(), "const", "", "value", valueWord(constant(n.getCondition())))); return null; });
    String[] t = always ? new String[] { step(k), text(n.getCondition()), R + "yes(" + k + ");", R + "no(" + k + ");" } : test(n.getCondition(), k, false);
    List<Cut> cuts = new ArrayList<>(List.of(new Cut(start(n.getCondition()), end(n.getCondition()), t[1])));
    cuts.add(new Cut(start(n.getThenStatement()), end(n.getThenStatement()), branch(n.getThenStatement(), k, "yes", t[2], 0)));
    if (n.getElseStatement() != null) cuts.add(new Cut(start(n.getElseStatement()), end(n.getElseStatement()), branch(n.getElseStatement(), k, "else", t[3], 0)));
    return three(t[0], cut(start(n), end(n), cuts), "");
  }
  /** while (…) and do … while (…) */
  String[] loop(StatementTree n, ExpressionTree cond, StatementTree body, boolean last) {
    int k = line(n, "while", last ? "do" : "while");
    boolean always = constant(cond) instanceof Boolean;        // while (true): the compiler must still see that it never ends
    String first = "", c;
    if (always) { c = text(cond); first = last ? "" : R + "s(" + k + ");" + R + "yes(" + k + ");"; under(k, () -> { more(k, "test", site(cond, "const", "", "value", valueWord(constant(cond)))); return null; }); } else { String[] t = test(cond, k, true); c = t[1]; if (!last) first = t[2]; }
    String f = first, b = inLoop(k, () -> branch(body, k, "yes", f, k));
    return three(last ? step(k) + R + "yes(" + k + ");" : "", cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(cond), end(cond), c), new Cut(start(body), end(body), b)))), "");
  }
  // for (int i = 0; i < n; i++): the beginning belongs to the first round. In every later round the last part comes first, then the question
  String[] rounds(ForLoopTree n) {
    int k = line(n, "while", "for");
    fn.rounds.push(new Round(k));
    List<Cut> cuts = new ArrayList<>();
    try {
      List<VariableTree> made = new ArrayList<>();
      under(k, () -> {
        for (StatementTree s : n.getInitializer()) if (s instanceof VariableTree) made.add((VariableTree) s); else cuts.add(new Cut(start(((ExpressionStatementTree) s).getExpression()), end(((ExpressionStatementTree) s).getExpression()), inHeader(((ExpressionStatementTree) s).getExpression(), k)));
        declarators(made, k, cuts, null, true);
        return null;
      });
    } finally { fn.rounds.pop(); }
    byId.get(k).more.remove("value");
    int open = src.indexOf('(', start(n)), at = open + 1;
    for (StatementTree s : n.getInitializer()) at = Math.max(at, s instanceof VariableTree ? ((VariableTree) s).getInitializer() != null ? end(((VariableTree) s).getInitializer()) : nameOf((VariableTree) s) : end(((ExpressionStatementTree) s).getExpression()));
    int semi1 = find(';', at), semi2 = find(';', n.getCondition() == null ? semi1 + 1 : end(n.getCondition()));
    String first = "";
    if (n.getCondition() == null || constant(n.getCondition()) instanceof Boolean) { first = R + "yes(" + k + ");"; more(k, "test", under(k, () -> site(semi1, semi2 + 1, "const", "", map("value", "T")))); } else {
      String[] t = test(n.getCondition(), k, false);
      cuts.add(new Cut(start(n.getCondition()), end(n.getCondition()), t[1])); first = t[2];
    }
    if (n.getUpdate().isEmpty()) cuts.add(new Cut(semi2 + 1, semi2 + 1, R + "s(" + k + ")"));
    boolean begun = false;
    for (ExpressionStatementTree s : n.getUpdate()) { ExpressionTree e = s.getExpression(); String t = under(k, () -> inHeader(e, k)); cuts.add(new Cut(start(e), end(e), (begun ? "" : R + "s(" + k + "),") + t)); begun = true; }
    String f = first;
    cuts.add(new Cut(start(n.getStatement()), end(n.getStatement()), inLoop(k, () -> branch(n.getStatement(), k, "yes", f, k))));
    return three(step(k), cut(start(n), end(n), cuts), "");
  }
  String inHeader(ExpressionTree e, int k) { if (quiet) return plain(e); String[] t = loose(e, k); return t[0].replace(';', ',') + t[1] + (t[2].isEmpty() ? "" : "," + t[2].replace(";", "")); }

  String[] each(EnhancedForLoopTree n) {
    int k = line(n, "for", "of");
    ExpressionTree e = n.getExpression();
    Out o = sub(k, e);
    more(k, "value", o.k);
    fn.rounds.push(new Round(k));
    String note;
    try { if (quiet) { variableOnly(n.getVariable()); note = ""; } else { int w = under(k, () -> variable(n.getVariable(), o.k)); more(w, "each", 1); note = R + "w" + letter(element(n.getVariable()).asType()) + "(" + w + "," + n.getVariable().getName() + ");"; } } finally { fn.rounds.pop(); }
    String b = inLoop(k, () -> branch(n.getStatement(), k, "yes", R + "f(" + k + ");" + note, k));
    return three(step(k), cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(e), end(e), o.t), new Cut(start(n.getStatement()), end(n.getStatement()), b)))), R + "l(" + k + ");");
  }

  // ---- switch

  String[] cases(SwitchTree n) {
    int k = line(n, "match", "");
    ExpressionTree e = n.getExpression();
    Out o = sub(k, e);
    more(k, "value", o.k);
    List<Cut> cuts = new ArrayList<>(List.of(new Cut(start(e), end(e), o.t)));
    fn.loops.push(new Loop(0, null));
    try { for (CaseTree c : n.getCases()) one(c, k, o.k, cuts, null); } finally { fn.loops.pop(); }
    return three(step(k), cut(start(n), end(n), cuts), "");
  }
  static final Deque<List<Integer>> results = new ArrayDeque<>();
  /** int x = switch (y) { case 1 -> 5; default -> 6; }; */
  Out choose(SwitchExpressionTree n) {
    int k = site(n, "choice", "switch");
    ExpressionTree e = n.getExpression();
    Out o = sub(k, e);
    List<Cut> cuts = new ArrayList<>(List.of(new Cut(start(e), end(e), o.t)));
    List<Integer> parts = new ArrayList<>();
    results.push(parts); fn.loops.push(new Loop(0, null));
    try { for (CaseTree c : n.getCases()) one(c, k, o.k, cuts, n); } finally { fn.loops.pop(); results.pop(); }
    more(k, "test", o.k, "of", o.k, "parts", parts);
    return new Out(note("e", type(n), "" + k, cut(start(n), end(n), cuts)), k);
  }
  /** One case. inside: it belongs to a switch that gives a value */
  @SuppressWarnings("unchecked")
  void one(CaseTree c, int k, int value, List<Cut> cuts, SwitchExpressionTree inside) {
    int q = under(k, () -> site(c, "branch", "case"));
    under(q, () -> {
      StringBuilder first = new StringBuilder(R + "yes(" + q + ");");
      Object labels = call(c, "getLabels"), guard = call(c, "getGuard");
      if (labels instanceof List) for (Object l : (List<Object>) labels) { Object p = call(l, "getPattern"); if (p instanceof Tree && !quiet) first.append(bound((Tree) p, value, 0, "")); }
      if (guard instanceof ExpressionTree && !quiet && !open((ExpressionTree) guard)) { Out g = expr((ExpressionTree) guard); cuts.add(new Cut(start((Tree) guard), end((Tree) guard), g.t)); }
      Tree body = c.getCaseKind() == CaseTree.CaseKind.RULE ? c.getBody() : null;
      if (body == null) {
        List<Cut> list = list(c.getStatements());
        if (list.isEmpty()) more(q, "empty", 1);               // case 1: case 2: …
        if (!list.isEmpty()) { Cut a = list.remove(0); cuts.add(new Cut(a.from, a.to, first + a.t)); cuts.addAll(list); }
      } else if (body instanceof ExpressionTree) {
        ExpressionTree e = (ExpressionTree) body;
        int l = line(e, "line", "expr"); Out o = sub(l, e);
        more(l, "value", o.k); if (o.k != 0) results.peek().add(o.k);
        cuts.add(new Cut(start(e), find(';', end(e)) + 1, "{" + first + R + "sk(" + l + ");yield " + o.t + src.substring(end(e), find(';', end(e)) + 1) + "}"));
      } else cuts.add(new Cut(start(body), end(body), body((StatementTree) body, first.toString(), 0)));
      return null;
    });
  }
  String[] yield_(YieldTree n) {
    int k = line(n, "line", "expr");
    Out o = sub(k, n.getValue());
    more(k, "value", o.k); if (o.k != 0 && !results.isEmpty()) results.peek().add(o.k);
    return three(R + "sk(" + k + ");", cut(start(n), end(n), new ArrayList<>(List.of(new Cut(start(n.getValue()), end(n.getValue()), o.t)))), "");
  }

  // ---- try

  String[] attempt(TryTree n) {
    int k = site(n, "try", "");
    List<Cut> cuts = new ArrayList<>();
    StringBuilder first = new StringBuilder();
    String before = "";
    if (!n.getResources().isEmpty()) {                         // try (Scanner in = new Scanner(file)) { … }
      int l = line(n.getResources().get(0), "line", "assign");
      before = step(l);
      for (Tree r : n.getResources()) if (r instanceof VariableTree) {
        VariableTree v = (VariableTree) r; ExpressionTree x = v.getInitializer();
        Out o = sub(l, x);
        cuts.add(new Cut(start(x), end(x), o.t));
        more(l, "value", o.k);
        if (quiet) variableOnly(v); else first.append(R).append("w(").append(under(l, () -> variable(v, o.k))).append(',').append(v.getName()).append(");");
      }
    }
    cuts.add(new Cut(start(n.getBlock()), end(n.getBlock()), under(k, () -> body(n.getBlock(), first.toString(), 0))));
    for (CatchTree c : n.getCatches()) {
      String name = c.getParameter().getName().toString();
      int q = under(k, () -> site(c, "except", name));
      int[] at = byId.get(q).at;
      info.append("line\t").append(q).append('\t').append(file).append('\t').append(at[0]).append('\t').append(at[2]).append('\n');
      under(q, () -> {
        int w = variable(c.getParameter(), 0);
        cuts.add(new Cut(start(c.getBlock()), end(c.getBlock()), body(c.getBlock(), R + "h(" + q + "," + w + "," + name + "," + fn.me + ");", 0)));
        return null;
      });
    }
    if (n.getFinallyBlock() != null) cuts.add(new Cut(start(n.getFinallyBlock()), end(n.getFinallyBlock()), under(k, () -> body(n.getFinallyBlock(), "", 0))));
    return three(before, cut(start(n), end(n), cuts), "");
  }

  // ---------------------------------------------------------------- the whole file

  String change() {
    moduleSite = site(0, src.length(), "module", Path.of(path).getFileName().toString().replaceAll("\\.java$", ""), map("once", 1));
    info.append("module\t").append(file).append('\t').append(moduleSite).append('\n');
    List<Cut> cuts = new ArrayList<>();
    up = moduleSite;
    for (Tree t : unit.getTypeDecls()) if (t instanceof ClassTree && real(t)) cuts.add(new Cut(start(t), end(t), cls((ClassTree) t, "")));
    return cut(0, src.length(), cuts);
  }
  void write(StringBuilder to) {
    to.append(json(List.of("F", file, path, src))).append('\n');
    for (Site s : all) to.append('[').append(s.id).append(',').append(s.up).append(',').append(s.file).append(',').append(s.at[0]).append(',').append(s.at[1]).append(',').append(s.at[2]).append(',').append(s.at[3]).append(',').append(json(s.kind)).append(',').append(json(s.name)).append(',').append(json(s.more)).append("]\n");
  }

  // ---------------------------------------------------------------- the work

  static final class Text extends SimpleJavaFileObject {
    final String t; final String of;
    Text(String of, String t) { super(Path.of(of).toUri(), Kind.SOURCE); this.t = t; this.of = of; }
    public CharSequence getCharContent(boolean lax) { return t; }
    public boolean isNameCompatible(String simple, Kind kind) { return true; }
  }

  /** Change <folder for the result> <main file> <source folders> <class path> [other files …] */
  public static void main(String[] a) throws IOException {
    Path out = Path.of(a[0]);
    JavaCompiler javac = ToolProvider.getSystemJavaCompiler();
    DiagnosticCollector<JavaFileObject> bad = new DiagnosticCollector<>();
    StandardJavaFileManager files = javac.getStandardFileManager(bad, Locale.ENGLISH, StandardCharsets.UTF_8);
    Path normal = Files.createDirectories(out.resolve("normal")), changed = Files.createDirectories(out.resolve("classes"));
    List<File> given = new ArrayList<>(List.of(new File(a[1])));
    for (int i = 4; i < a.length; i++) given.add(new File(a[i]));
    List<String> options = new ArrayList<>(List.of("-g", "-nowarn", "-proc:none", "-Xlint:none", "-Xmaxerrs", "1000", "-d", normal.toString(), "-sourcepath", a[2], "-classpath", a[3].isEmpty() ? normal.toString() : a[3]));
    Map<String, CompilationUnitTree> units = new LinkedHashMap<>();
    JavacTask task = (JavacTask) javac.getTask(new StringWriter(), files, bad, options, null, files.getJavaFileObjectsFromFiles(given));
    task.addTaskListener(new TaskListener() { public void finished(TaskEvent e) { if (e.getKind() == TaskEvent.Kind.PARSE && e.getCompilationUnit() != null) units.putIfAbsent(e.getSourceFile().toUri().toString(), e.getCompilationUnit()); } });
    task.parse(); task.analyze();
    List<Object> errors = new ArrayList<>();
    for (Diagnostic<? extends JavaFileObject> d : bad.getDiagnostics()) if (d.getKind() == Diagnostic.Kind.ERROR) errors.add(asList(d.getSource() == null ? "" : Path.of(d.getSource().toUri()).toString(), d.getLineNumber(), d.getColumnNumber(), d.getCode(), d.getMessage(Locale.ENGLISH), d.toString()));
    List<String> names = new ArrayList<>();
    for (CompilationUnitTree u : units.values()) names.add(Path.of(u.getSourceFile().toUri()).toString());
    if (!errors.isEmpty()) { result(out, map("errors", errors, "files", names)); return; }

    trees = Trees.instance(task); where = trees.getSourcePositions(); types = task.getTypes(); elements = task.getElements();
    String main = null;
    int number = 0;
    List<Change> all = new ArrayList<>();
    for (CompilationUnitTree u : units.values()) {
      if (u.getSourceFile().getName().endsWith("module-info.java") || u.getSourceFile().getName().endsWith("package-info.java")) continue;
      root = new TreePath(u);
      for (Tree t : u.getTypeDecls()) if (t instanceof ClassTree) {
        Element c = element(t); fileOfClass.put(c, number);
        if (main == null && number == 0) for (Element m : c.getEnclosedElements()) if (m.getKind() == ElementKind.METHOD && m.getSimpleName().contentEquals("main") && isStatic(m)) main = binary((TypeElement) c);
      }
      number++;
    }
    if (main == null) { result(out, map("errors", List.of(), "files", names, "noMain", 1)); return; }
    mainClass = main;
    // Our notes can make a problem that the program itself does not have. Then the function with the problem gets fewer notes, and we try again
    StandardJavaFileManager ours = javac.getStandardFileManager(null, Locale.ENGLISH, StandardCharsets.UTF_8);
    int tries = 0; List<Object> lost = new ArrayList<>();
    for (;; tries++) {
      sites.setLength(0); info.setLength(0); next = 1; all.clear(); int f = 0;
      List<JavaFileObject> texts = new ArrayList<>();
      for (CompilationUnitTree u : units.values()) {
        if (u.getSourceFile().getName().endsWith("module-info.java") || u.getSourceFile().getName().endsWith("package-info.java")) continue;
        root = new TreePath(u);
        Change c = new Change(u, f++);
        for (Tree t : u.getTypeDecls()) if (t instanceof ClassTree) info.append("class\t").append(binary((TypeElement) element(t))).append('\t').append(c.file).append('\n');
        String t = levels.getOrDefault(c.path, 0) > 0 ? c.src : c.change();
        if (levels.getOrDefault(c.path, 0) > 0) { c.moduleSite = c.site(0, c.src.length(), "module", "", map("once", 1)); info.append("module\t").append(c.file).append('\t').append(c.moduleSite).append('\n'); }
        c.write(sites); all.add(c); texts.add(new Text(c.path, t));
        if (System.getenv("CJ_SHOW") != null) System.err.println(t);
      }
      DiagnosticCollector<JavaFileObject> worse = new DiagnosticCollector<>();
      List<String> how = new ArrayList<>(List.of("-g", "-nowarn", "-proc:none", "-Xlint:none", "-Xmaxerrs", "1000", "-implicit:none", "-d", changed.toString(), "-classpath", System.getProperty("java.class.path") + (a[3].isEmpty() ? "" : File.pathSeparator + a[3])));
      if (javac.getTask(new StringWriter(), ours, worse, how, null, texts).call()) break;
      boolean any = false;
      for (Diagnostic<? extends JavaFileObject> d : worse.getDiagnostics()) if (d.getKind() == Diagnostic.Kind.ERROR) {
        if (System.getenv("CJ_WHY") != null) System.err.println(d);
        Change c = null;
        for (Change q : all) if (d.getSource() instanceof Text && q.path.equals(((Text) d.getSource()).of)) c = q;
        if (c == null) continue;
        int[] best = null;
        for (int[] q : c.functions) if (d.getLineNumber() >= q[0] && d.getLineNumber() <= q[1] && (best == null || q[1] - q[0] < best[1] - best[0]) && levels.getOrDefault(c.path + ":" + q[2], 0) < 3) best = q;
        String key = best == null || tries > 8 ? c.path : c.path + ":" + best[2];
        if (levels.getOrDefault(key + "#" + tries, 0) == 0) { levels.put(key + "#" + tries, 1); levels.merge(key, 1, Integer::sum); }
        any = true;
      }
      if (!any || tries > 12) { result(out, map("errors", List.of(), "files", names, "broken", worse.getDiagnostics().isEmpty() ? "" : worse.getDiagnostics().get(0).toString())); return; }
    }
    for (Map.Entry<String, Integer> q : levels.entrySet()) if (!q.getKey().contains("#")) lost.add(asList(q.getKey(), q.getValue()));
    Files.write(out.resolve("run.sites"), sites.toString().getBytes(StandardCharsets.UTF_8));
    Files.write(out.resolve("java.info"), ("size\t" + next + "\t" + all.size() + "\n" + info).getBytes(StandardCharsets.UTF_8));
    task.generate();                                           // the program as it is: only this one can tell "slow" from "never ends"
    result(out, map("errors", List.of(), "files", names, "main", main, "lost", lost));
  }
  static List<Object> asList(Object... x) { return Arrays.asList(x); }
  static void result(Path out, Map<String, Object> m) throws IOException { Files.write(out.resolve("java.result"), json(m).getBytes(StandardCharsets.UTF_8)); }
}
