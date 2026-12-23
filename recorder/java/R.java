package _cj_;

// Writes the diary while a Java program runs. The changed text of the program (see Change.java) calls these functions.
// Every value goes in and comes out again unchanged, so the program does the same as without us.
// The words of the diary are explained in engine/tape/read.js.

import java.io.*;
import java.lang.management.*;
import java.lang.ref.WeakReference;
import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

public final class R {
  private R() { }
  static final int WINDOW = 64, DEPTH = 200;                   // how many values of a list; how many new things at once
  static final Path FOLDER = Path.of(System.getenv("CJ_JAVA"));
  static final Path TAPE = FOLDER.resolve("run.tape");
  static final boolean FIRST = "1".equals(System.getenv("CJ_FIRST"));      // keep the beginning of a long run, and not its end
  static final long HALF;

  // ---------------------------------------------------------------- what we know about the places in the text (Change.java wrote it down)

  static String[] names = new String[0];                       // the name of a variable that gets a value here
  static int[] home = new int[0];                              // -1: a variable of the function. Else it belongs to a class, and this is the number of its file
  static int[] fileOf = new int[0], lineOf = new int[0], endOf = new int[0];        // for lines and functions
  static String[][] params = new String[0][];
  static String[] because = new String[0];                     // how Java names this value in a NullPointerException
  static int[] moduleSite = new int[0];
  static String[][] constants = new String[0][];               // what the variables of a class hold at the beginning: name, value, name, value …
  static final Map<String, Integer> classes = new HashMap<>(); // name of a class -> number of its file
  static final Map<String, Integer> fields = new HashMap<>();  // Shop.count -> the place where it stands

  // ---------------------------------------------------------------- the diary

  static OutputStream tape;
  static StringBuilder buf = new StringBuilder(1 << 17);
  static boolean on = true, full = false;
  static long count = 0, last = System.nanoTime();
  static int part = 0;

  static void add(String line) {
    if (!on) return;
    buf.append(line);
    if ((++count & 1023) == 0) slow();
  }
  static void ev(char c, int k, String w) { add(c + Integer.toString(k) + '\t' + w + '\n'); }
  static void slow() {
    if (buf.length() > 65536) flush();
    if (count >= HALF) { if (FIRST) { flush(); on = false; write("run.short", "1"); } else full = true; }
  }
  static void flush() {
    if (buf.length() == 0) return;
    try { tape.write(buf.toString().getBytes(StandardCharsets.UTF_8)); } catch (IOException e) { on = false; }
    buf.setLength(0); last = System.nanoTime();
  }
  static void write(String name, String text) { try { Files.write(FOLDER.resolve(name), text.getBytes(StandardCharsets.UTF_8)); } catch (IOException e) { /* the folder is gone */ } }

  // ---------------------------------------------------------------- threads and calls

  static final class State {
    final Thread thread; final int n; final Call top = new Call(0, null, 0, null); Call cur = top;
    int nullAt, nullCall, nullThing;                           // where the last "null" came from
    State(Thread t, int n) { thread = t; this.n = n; }
  }
  static final Map<Thread, State> states = new WeakHashMap<>();
  static State now = null;
  static int threads = 0, calls = 0, marks = 0, epoch = 0, number = 0, errors = 0;
  static boolean busy = false;                                 // we look at something ourselves: what this runs is not part of the program

  static State me() {
    State s = now;
    Thread t = Thread.currentThread();
    if (s != null && s.thread == t) return s;
    s = states.get(t);
    if (s == null) states.put(t, s = new State(t, threads++));
    if (now != null) add("T" + s.n + "\n");
    return now = s;
  }

  // ---------------------------------------------------------------- values

  /** What we wrote about an object the last time */
  static final class Thing extends WeakReference<Object> {
    final int hash; Thing next; int n = 0, error = 0; String box = "", type = ""; Class<?> level; Map<String, String> fields; int size = -1, epoch = -1, part = -1; Field[] own;
    Thing(Object x, int hash) { super(x); this.hash = hash; }
  }
  static Thing[] table = new Thing[4096];
  static int filled = 0;
  static Thing find(Object x, boolean make) {
    int h = System.identityHashCode(x), i = h & (table.length - 1);
    for (Thing t = table[i]; t != null; t = t.next) if (t.hash == h && t.get() == x) return t;
    if (!make) return null;
    if (filled > table.length) grow();
    i = h & (table.length - 1);
    Thing t = new Thing(x, h); t.next = table[i]; table[i] = t; filled++;
    return t;
  }
  static void grow() {                                         // objects that nobody uses any more are left out
    Thing[] old = table, all = new Thing[old.length * 2];
    int n = 0;
    for (Thing t : old) while (t != null) { Thing next = t.next; if (t.get() != null) { int i = t.hash & (all.length - 1); t.next = all[i]; all[i] = t; n++; } t = next; }
    table = all; filled = n;
  }

  static String quote(String t) {
    StringBuilder b = new StringBuilder(t.length() + 8).append('"');
    for (int i = 0; i < t.length(); i++) {
      char c = t.charAt(i);
      if (c == '"' || c == '\\') b.append('\\').append(c);
      else if (c == '\n') b.append("\\n"); else if (c == '\t') b.append("\\t"); else if (c == '\r') b.append("\\r");
      else if (c < 32 || c == 127 || (c >= 0xD800 && c < 0xE000 && !pair(t, i)) || c == 0x2028 || c == 0x2029) b.append(String.format("\\u%04x", (int) c));
      else b.append(c);
    }
    return b.append('"').toString();
  }
  static boolean pair(String t, int i) { return Character.isHighSurrogate(t.charAt(i)) ? i + 1 < t.length() && Character.isLowSurrogate(t.charAt(i + 1)) : i > 0 && Character.isHighSurrogate(t.charAt(i - 1)); }
  static String text(String x) { return x.length() <= 300 ? "s" + quote(x) : "S" + x.length() + " " + quote(x.substring(0, 300)); }

  static String word(int x) { return "i" + x; }
  static String word(long x) { return "i" + x; }
  static String word(short x) { return "i" + x; }
  static String word(byte x) { return "i" + x; }
  static String word(double x) { return "f" + x; }
  static String word(float x) { return "f" + x; }
  static String word(boolean x) { return x ? "T" : "F"; }
  static String word(char x) { return "r" + quote(x == '\n' ? "'\\n'" : x == '\t' ? "'\\t'" : x == 0 ? "'\\0'" : "'" + x + "'"); }
  /** A value as one word. An object gets a number, and we write down what is in it */
  static String word(Object x) {
    if (x == null) return "n";
    if (x instanceof String) return text((String) x);
    if (x instanceof Integer || x instanceof Long || x instanceof Short || x instanceof Byte) return "i" + x;
    if (x instanceof Double || x instanceof Float) return "f" + x;
    if (x instanceof Boolean) return (Boolean) x ? "T" : "F";
    if (x instanceof Character) return word((char) (Character) x);
    if (x instanceof Enum && !rich(x)) return "r" + quote(((Enum<?>) x).name());
    Thing t = find(x, true);
    if (t.n == 0) {
      String p = plain(x);
      if (p != null) return p;
      t.n = ++number; t.box = boxOf(x); t.type = nameOf(x);
      tell(x, t);
    } else if (t.part != part) tell(x, t);
    return "o" + t.n;
  }
  /** Things of the library that never change: a date, a big number, a file name */
  static String plain(Object x) {
    Class<?> c = x.getClass();
    String n = c.getName();
    if (x instanceof Class) return "r" + quote("class " + typeOf((Class<?>) x));
    if (n.contains("$$Lambda") || java.lang.reflect.Proxy.isProxyClass(c)) return "k\"a function\"";
    if (n.startsWith("java.time.") || n.equals("java.math.BigDecimal") || n.equals("java.math.BigInteger") || n.equals("java.util.UUID") || n.equals("java.util.Locale") || n.equals("java.util.regex.Pattern") || x instanceof File || (x instanceof Path && !own(c)) || n.equals("java.net.URI") || n.equals("java.net.URL")) {
      String t = x.toString();
      return "r" + quote(t.length() > 200 ? t.substring(0, 200) + "…" : t);
    }
    return null;
  }
  static final ClassValue<Boolean> OWN = new ClassValue<>() { protected Boolean computeValue(Class<?> c) { if (c.isArray() || c.isPrimitive()) return false; String n = c.getName(); int i = n.indexOf('$'); return classes.containsKey(n) || (i > 0 && classes.containsKey(n.substring(0, i))); } };
  static boolean own(Class<?> c) { return OWN.get(c); }
  static final ClassValue<String> TYPE = new ClassValue<>() {
    protected String computeValue(Class<?> c) {
      if (c.isArray()) return typeOf(c.getComponentType()) + "[]";
      if (own(c)) { if (!c.getSimpleName().isEmpty()) return c.getSimpleName(); Class<?>[] is = c.getInterfaces(); return typeOf(is.length > 0 ? is[0] : c.getSuperclass()); }        // new Runnable() { … }
      if (!Modifier.isPublic(c.getModifiers()) || c.getSimpleName().isEmpty()) {       // List.of() gives a class with a strange name: we say List
        for (Class<?> q : new Class<?>[] { List.class, SortedSet.class, Set.class, Map.class, Map.Entry.class, Deque.class, Queue.class, Collection.class, Iterator.class, java.util.stream.Stream.class, java.util.stream.IntStream.class, java.util.concurrent.ExecutorService.class, Path.class }) if (q.isAssignableFrom(c)) return q == Map.Entry.class ? "Entry" : q.getSimpleName();
        for (Class<?> q = c.getSuperclass(); q != null; q = q.getSuperclass()) if (Modifier.isPublic(q.getModifiers()) && q != Object.class) return q.getSimpleName();
      }
      return c.getSimpleName();
    }
  };
  /** enum Size { BIG(3); final int n; … }: BIG is an object with fields. Without fields the name says everything */
  static boolean rich(Object x) { return own(((Enum<?>) x).getDeclaringClass()) && FIELDS.get(x.getClass()).length > 0; }
  static String nameOf(Object x) { return x instanceof Enum ? ((Enum<?>) x).getDeclaringClass().getSimpleName() + "." + ((Enum<?>) x).name() : typeOf(x.getClass()); }
  static String typeOf(Class<?> c) { return c == null ? "Object" : TYPE.get(c); }
  static boolean fromJava(Object x) { String n = x.getClass().getName(); return n.startsWith("java."); }
  static String boxOf(Object x) {
    if (x.getClass().isArray()) return "list";
    if (x instanceof Throwable) return "error";
    if (x instanceof Enum) return "enum";
    if (own(x.getClass())) return "object";
    if (!fromJava(x)) return "other";
    if (x instanceof List) return "list";
    if (x instanceof Map) return "dict";
    if (x instanceof Set) return "set";
    if (x instanceof Queue) return "deque";
    if (x instanceof Collection) return "list";
    return wraps(x) == null ? "other" : "object";
  }
  /** Small things of the library with one value in them: { name, value } */
  static Object[] wraps(Object x) {
    if (x instanceof StringBuilder || x instanceof StringBuffer) return new Object[] { "text", x.toString() };
    if (x instanceof Optional) return new Object[] { "value", ((Optional<?>) x).orElse(null) };
    if (x instanceof OptionalInt) return new Object[] { "value", ((OptionalInt) x).isPresent() ? ((OptionalInt) x).getAsInt() : null };
    if (x instanceof OptionalDouble) return new Object[] { "value", ((OptionalDouble) x).isPresent() ? ((OptionalDouble) x).getAsDouble() : null };
    if (x instanceof Map.Entry) return new Object[] { "key", ((Map.Entry<?, ?>) x).getKey(), "value", ((Map.Entry<?, ?>) x).getValue() };
    if (x instanceof java.util.concurrent.atomic.AtomicInteger || x instanceof java.util.concurrent.atomic.AtomicLong) return new Object[] { "value", ((Number) x).longValue() };
    if (x instanceof java.util.concurrent.atomic.AtomicBoolean) return new Object[] { "value", ((java.util.concurrent.atomic.AtomicBoolean) x).get() };
    if (x instanceof java.util.concurrent.atomic.AtomicReference) return new Object[] { "value", ((java.util.concurrent.atomic.AtomicReference<?>) x).get() };
    return null;
  }
  static final ClassValue<Field[]> FIELDS = new ClassValue<>() {
    protected Field[] computeValue(Class<?> c) {
      List<Field> out = new ArrayList<>();
      List<Class<?>> all = new ArrayList<>();
      for (Class<?> q = c; q != null && q != Object.class; q = q.getSuperclass()) if (own(q)) all.add(0, q);
      for (Class<?> q : all) for (Field f : q.getDeclaredFields()) if (!Modifier.isStatic(f.getModifiers()) && !f.isSynthetic()) try { f.setAccessible(true); out.add(f); } catch (RuntimeException e) { /* we may not look at it */ }
      return out.toArray(new Field[0]);
    }
  };

  static final ArrayDeque<Object> waiting = new ArrayDeque<>();
  static void tell(Object x, Thing t) {
    t.part = part; t.fields = new HashMap<>(); t.size = -1; t.epoch = -1;
    add("n" + t.n + "\t" + t.box + "\t" + t.type + "\n");
    if (t.box.equals("other")) return;
    waiting.add(x);
    if (busy) return;
    busy = true;
    try { for (int k = 0; !waiting.isEmpty() && k < DEPTH; k++) { Object y = waiting.poll(); scan(y, find(y, true), null); } } catch (RuntimeException e) { /* another thread changes it just now */ } finally { busy = false; waiting.clear(); }
  }

  /** Compares the content with what we know, and writes down the differences. "U": nobody of us saw how it changed */
  static void scan(Object x, Thing t, String mark) {
    boolean fresh = t.size < 0;
    Map<String, String> old = t.fields;
    String[] m = { fresh ? null : mark };
    t.epoch = epoch;
    int size;
    if (locked(x)) return;
    if (t.box.equals("list") || t.box.equals("deque")) {
      size = sizeOf(x);
      int n = size <= WINDOW ? size : WINDOW - 4;
      if (x.getClass().isArray()) {
        for (int i = 0; i < n; i++) put(t, m, Integer.toString(i), cell(x, i));
        if (size > WINDOW) for (int i = size - 4; i < size; i++) put(t, m, Integer.toString(i), cell(x, i));
      } else {
        int i = 0;
        for (Object v : (Collection<?>) x) { if (i >= n) break; put(t, m, Integer.toString(i++), word(v)); }
        if (size > WINDOW && x instanceof List) { ListIterator<?> it = ((List<?>) x).listIterator(size - 4); for (i = size - 4; it.hasNext(); i++) put(t, m, Integer.toString(i), word(it.next())); }
      }
    } else if (t.box.equals("dict") || t.box.equals("set")) {
      size = sizeOf(x);
      Set<String> here = new HashSet<>();
      if (x instanceof Map) for (Map.Entry<?, ?> q : ((Map<?, ?>) x).entrySet()) { String k = word(q.getKey()); here.add(k); put(t, m, k, word(q.getValue())); if (here.size() >= WINDOW) break; }
      else for (Object v : (Collection<?>) x) { String k = word(v); here.add(k); put(t, m, k, "T"); if (here.size() >= WINDOW) break; }
      if (size <= WINDOW && old.size() > here.size()) for (Iterator<String> it = old.keySet().iterator(); it.hasNext();) { String k = it.next(); if (!here.contains(k)) { mark(m); add("d" + t.n + "\t" + k + "\n"); it.remove(); } }
    } else if (t.box.equals("error")) {
      put(t, m, "message", word(messageOf((Throwable) x)));
      size = 1 + ownFields(x, t, m);
    } else {
      Object[] one = wraps(x);
      if (one != null) { for (int i = 0; i < one.length; i += 2) put(t, m, (String) one[i], word(one[i + 1])); size = one.length / 2; } else size = ownFields(x, t, m);
    }
    if (size != t.size) { mark(m); add("z" + t.n + "\t" + size + "\n"); t.size = size; }
  }
  static int ownFields(Object x, Thing t, String[] m) {
    Field[] all = FIELDS.get(x.getClass());
    int n = 0;
    for (Field f : all) { if (t.level != null && !f.getDeclaringClass().isAssignableFrom(t.level)) continue; n++; try { put(t, m, f.getName(), read(f, x)); } catch (IllegalAccessException e) { /* we may not look at it */ } }        // while an object is made, the fields of the later classes do not have their values yet
    return n;
  }
  static String read(Field f, Object x) throws IllegalAccessException { return word(f.get(x)); }
  static void mark(String[] m) { if (m[0] != null) { if (!m[0].isEmpty()) add(m[0]); m[0] = null; } }
  static void put(Thing t, String[] m, String key, String w) {
    if (w.equals(t.fields.get(key))) return;
    mark(m);
    add("o" + t.n + "\t" + key + "\t" + w + "\n");
    t.fields.put(key, w);
  }
  static String cell(Object a, int i) {
    if (a instanceof int[]) return word(((int[]) a)[i]);
    if (a instanceof Object[]) return word(((Object[]) a)[i]);
    return word(Array.get(a, i));
  }
  static int sizeOf(Object x) { return x.getClass().isArray() ? Array.getLength(x) : x instanceof Map ? ((Map<?, ?>) x).size() : x instanceof Collection ? ((Collection<?>) x).size() : -1; }
  /** Vector and others hold a lock while they work. With more than one thread we do not wait for it: the program could stand still for ever */
  static boolean locked(Object x) { return threads > 1 && (x instanceof Vector || x instanceof Hashtable || x.getClass().getName().startsWith("java.util.Collections$Synchronized")) && !Thread.holdsLock(x); }

  /** Did somebody change this thing since we saw it last? */
  static void look(Object x, String mark) {
    Thing t = find(x, false);
    if (t == null || t.n == 0) { word(x); return; }
    if (t.box.equals("other") || t.box.isEmpty()) return;
    if (t.part != part) { tell(x, t); return; }
    if (busy) return;
    boolean box = !(t.box.equals("object") || t.box.equals("enum")) || wraps(x) != null;
    if (mark != null && !box) return;                          // our own objects: every change is seen anyway
    busy = true;
    try { if (t.epoch != epoch || mark == null || (sizeOf(x) >= 0 && sizeOf(x) != t.size)) scan(x, t, mark == null ? "" : mark); } catch (RuntimeException e) { /* another thread changes it just now */ } finally { busy = false; }
  }
  static boolean isThing(Object x) { return x != null && !(x instanceof String) && !(x instanceof Number) && !(x instanceof Boolean) && !(x instanceof Character) && !(x instanceof Enum && !rich(x)); }
  /** The word of a value, and if it is an object we look into it too */
  static String see(State s, Object x) {
    if (!isThing(x)) return word(x);
    s.cur.saw(x); look(x, "U\n");
    return word(x);
  }
  static String ref(Object x) { if (!isThing(x)) return "o0"; String w = word(x); return w.charAt(0) == 'o' ? w : "o0"; }

  // ---------------------------------------------------------------- lines

  public static synchronized void s(int k) {                   // a line begins
    if (busy) return;
    State s = me();
    if (full) restart(s);
    s.cur.clear(); shut(s);
    s.cur.at = k;
    add("s" + k + "\n");
  }
  /** The same in the middle of a line (a switch that gives a value): what we remember about this line stays */
  public static synchronized void sk(int k) { if (busy) return; State s = me(); shut(s); s.cur.at = k; add("s" + k + "\n"); }
  public static int si(int k) { s(k); return k; }
  /** static int x = …: the line k begins, and the value goes to the place w */
  public static int sw(int k, int w) { s(k); return w; }
  /** if (x instanceof Shop s): here we only see "yes". If the next line is somewhere else, it was "no" */
  public static synchronized void p(int k) { if (busy) return; s(k); now.cur.open = k; }
  public static boolean p1(int k) { p(k); return true; }
  static void shut(State s) { int k = s.cur.open; if (k != 0) { s.cur.open = 0; add("t" + k + "\t0\n"); } }
  public static synchronized void yes(int k) { if (busy) return; State s = me(); s.cur.open = 0; add("t" + k + "\t1\n"); }
  public static synchronized void no(int k) { if (busy) return; State s = me(); s.cur.open = 0; add("t" + k + "\t0\n"); }
  public static synchronized boolean t(int k, boolean x) { if (busy) return x; me(); add("t" + k + (x ? "\t1\n" : "\t0\n")); return x; }
  public static synchronized void f(int k) { if (busy) return; State s = me(); if (full) restart(s); s.cur.clear(); s.cur.at = k; add("f" + k + "\n"); }          // a new round of a loop
  public static synchronized void br(int k) { if (busy) return; me().cur.broke = k; }
  public static synchronized void l(int k) { if (busy) return; State s = me(); shut(s); if (s.cur.broke == k) { s.cur.broke = 0; return; } add("F" + k + "\n"); }      // the loop has nothing left
  public static synchronized int mark() { if (busy) return 0; me(); add("C" + ++marks + "\n"); return marks; }

  // ---------------------------------------------------------------- calls

  static final int MINE = 1, MAYBE = 2, PURE = 4, OUTSIDE = 8;
  public static synchronized int c(int k, int how) { if (busy) return k; called(me(), k, how, null, "-"); return k; }       // a function will be called
  public static synchronized int cm(int k, int how, Object obj) { if (busy) return k; State s = me(); s.cur.saw(obj); called(s, k, how, obj, word(obj)); return k; }
  public static synchronized <T> T m(int k, int how, T obj) {  // obj.name(…) will be called
    if (busy) return obj;
    State s = me();
    if (obj == null) { s.nullCall = s.nullAt; return null; }
    if (isThing(obj)) { s.cur.saw(obj); look(obj, "U\n"); }
    called(s, k, how, obj, word(obj));
    return obj;
  }
  static void called(State s, int k, int how, Object obj, String w) {
    boolean mine = (how & MINE) != 0 || ((how & MAYBE) != 0 && obj != null && (own(obj.getClass()) || obj.getClass().getName().contains("$$Lambda")));
    if ((how & OUTSIDE) != 0) touch();
    s.cur.push(mine ? MINE : how & PURE);
    add("c" + k + (mine ? "\t1\t" : "\t0\t") + w + "\n");
  }
  static void done(State s) {                                  // … and it is over
    Call c = s.cur;
    Object t = c.pop();
    if (t instanceof Integer && (Integer) t == 0) { epoch++; for (int i = Math.max(0, c.looked - 12); i < c.looked; i++) look(c.seen[i], null); }
  }
  public static synchronized void rv(int k) { if (busy) return; State s = me(); done(s); add("v" + k + "\tU\n"); }
  static boolean touched = false;
  static void touch() { if (!touched) { touched = true; write("run.touched", ""); } }
  public static synchronized int exit(int n) { if (!busy) { me(); add("." + n + "\n"); flush(); on = false; } return n; }

  /** x instanceof Shop s, case Shop s: s gets its value. is: the place of the question, and the answer was yes */
  public static synchronized boolean wt(int k, int is, Object x) { if (busy) return true; State s = me(); if (is != 0) add("v" + is + "\tT\n"); wrote(s, k, x, see(s, x)); return true; }

  /** The variables of a class belong to its file. The first time that we come there, the diary gets them */
  static boolean[] opened;
  static final Map<Integer, Call> modules = new LinkedHashMap<>();
  static void module(int file) {
    if (file < 0 || opened[file]) return;
    opened[file] = true;
    Call c = new Call(++calls, null, moduleSite[file], null);
    String[] all = constants[file];
    modules.put(file, c);
    open(c);
    for (int i = 0; i < all.length; i += 3) { c.put(all[i], new Word(all[i + 1])); add("w" + all[i + 2] + "\t" + all[i + 1] + "\n"); }
    add("l" + c.id + "\t1\n");
  }
  static final class Word { final String w; Word(String w) { this.w = w; } }

  public static synchronized Call in(int k, Call outer, int mark, Object[] values) {        // a function starts
    if (busy) return null;
    State s = me();
    if (full) restart(s);
    module(fileOf[k]);
    shut(s);
    Call c = new Call(++calls, s.cur, k, outer);
    c.at = k; c.part = part;
    s.cur = c;
    add("e" + c.id + "\t" + k + "\t" + (outer == null ? 0 : outer.id) + (mark != 0 ? "\t" + mark : "") + "\n");
    String[] p = params[k];
    for (int i = 0; i < values.length; i++) { ev('p', i, see(s, values[i])); if (i < p.length) c.put(p[i], values[i]); }
    c.clear();
    return c;
  }
  static final Object[] NOTHING = new Object[0];
  /** A constructor starts. The fields of its class have their first values now */
  public static synchronized Call inc(int k, Call outer, Object self, Class<?> of, Object[] values) {
    if (busy) return null;
    Thing t = find(self, true);
    if (t.n == 0) begin(self, t, of);
    t.level = of == self.getClass() ? null : of;
    Call c = in(k, outer, 0, values);
    fresh(self, of);
    return c;
  }
  /** super(name): this constructor begins before the one of the class above it. l: the line, k: the call */
  public static synchronized int before(int f, int l, int k, int how, Object[] values) { if (busy) return 0; in(f, null, 0, values); s(l); called(me(), k, how, null, "-"); return 0; }
  public static synchronized Call after(int k, int name, Object self, Class<?> of) {
    if (busy) return null;
    State s = me();
    done(s); add("v" + k + "\tU\n");
    fresh(self, of);
    wrote(s, name, self, word(self));
    return s.cur;
  }
  static void begin(Object x, Thing t, Class<?> of) { t.level = of; t.n = ++number; t.box = boxOf(x); t.type = nameOf(x); t.part = part; t.fields = new HashMap<>(); add("n" + t.n + "\t" + t.box + "\t" + t.type + "\n"); }
  /** The fields of a new object: "int count = 0;" gave them their values, or Java itself */
  static void fresh(Object x, Class<?> of) {
    Thing t = find(x, true);
    if (t.n == 0) begin(x, t, of);
    t.level = of == x.getClass() ? null : of;
    if (t.fields == null) return;
    int n = 0;
    for (Field f : FIELDS.get(x.getClass())) {
      if (!f.getDeclaringClass().isAssignableFrom(of)) continue;
      n++;
      if (t.fields.containsKey(f.getName())) continue;
      Integer k = fields.get(f.getDeclaringClass().getName() + "." + f.getName());
      try { String w = read(f, x); if (k != null) add("W" + k + "\to" + t.n + "\n"); add("o" + t.n + "\t" + f.getName() + "\t" + w + "\n"); t.fields.put(f.getName(), w); } catch (IllegalAccessException e) { /* we may not look at it */ }
    }
    if (n != t.size) { add("z" + t.n + "\t" + n + "\n"); t.size = n; }
  }
  public static synchronized <T> T rn(int k, T x) {            // new Shop(…) of the project gave this object
    if (busy) return x;
    State s = me(); done(s);
    if (boxOf(x).equals("object") && find(x, true).n == 0) fresh(x, x.getClass());
    find(x, true).level = null;
    ev('v', k, see(s, x));
    return x;
  }
  public static synchronized void out(Call c) {                // the function is over
    if (busy || c == null) return;
    State s = me();
    if (s.cur != c) back(s, c);
    shut(s);
    add("l" + c.id + (c.bad ? "\t0\n" : "\t1\n"));
    s.cur = c.up;
    if (s.cur == s.top && System.nanoTime() - last > 5000000) flush();
  }
  static void back(State s, Call c) { while (s.cur != c && s.cur != s.top) { add("l" + s.cur.id + "\t0\n"); s.cur = s.cur.up; } s.cur = c; }        // the stack was full: some calls could not say goodbye
  public static synchronized void xx(Throwable e, Call c) { if (busy || c == null) return; State s = me(); if (s.cur != c) back(s, c); thrown(s, e); c.bad = true; }        // an exception leaves the function
  public static synchronized void h(int k, int name, Throwable e, Call c) {                 // catch (…)
    if (busy) return;
    State s = me();
    if (c != null && s.cur != c) back(s, c);
    int n = thrown(s, e);
    s.cur.clear();
    add("h" + k + "\t" + n + "\n");
    if (name != 0) w(name, e);
  }

  // ---------------------------------------------------------------- exceptions

  static Field MESSAGE;
  static String messageOf(Throwable e) {
    try { if (MESSAGE != null) { Object t = MESSAGE.get(e); if (t != null) return (String) t; } } catch (ReflectiveOperationException q) { /* then we ask it */ }
    if (own(e.getClass())) return null;                        // its getMessage() is a function of the program: we do not run it
    try { return e.getMessage(); } catch (RuntimeException q) { return null; }
  }
  static final java.util.regex.Pattern OURS = java.util.regex.Pattern.compile("the return value of \"_cj_\\.R\\.(\\w+)\\([^)]*\\)\"");
  /** Java explains a null with the text of the program. There it sees our notes. We put the original words back */
  static void repair(State s, Throwable e) {
    if (!(e instanceof NullPointerException) || MESSAGE == null) return;
    String t = e.getMessage();
    if (t == null || !t.contains("_cj_")) return;
    java.util.regex.Matcher m = OURS.matcher(t);
    if (!m.find()) return;
    int k = m.group(1).equals("m") ? s.nullCall : m.group(1).equals("o") || m.group(1).equals("oo") ? s.nullThing : s.nullAt;
    String why = k > 0 && k < because.length ? because[k] : null;
    t = why == null ? t.substring(0, Math.max(0, t.indexOf(" because "))) : t.substring(0, m.start()) + why + t.substring(m.end());
    try { MESSAGE.set(e, t); } catch (ReflectiveOperationException q) { /* then it stays */ }
  }
  static int thrown(State s, Throwable e) {
    Thing t = find(e, true);
    if (t.error != 0) return t.error;
    t.error = ++errors;
    repair(s, e);
    Throwable real = e instanceof ExceptionInInitializerError && e.getCause() != null ? e.getCause() : e;
    if (real != e) repair(s, real);
    String message = messageOf(real);
    StringBuilder mro = new StringBuilder();
    for (Class<?> c = real.getClass(); c != null && c != Object.class; c = c.getSuperclass()) mro.append(mro.length() > 0 ? "," : "").append(quote(typeOf(c)));
    int[] at = whereOf(s, real);
    Throwable cause = real.getCause();
    String more = cause == null || cause == real ? "" : "\"cause\":" + quote(typeOf(cause.getClass()) + (messageOf(cause) == null ? "" : ": " + messageOf(cause)));
    if (message != null && message.length() > 500) message = message.substring(0, 500) + "…";
    add("x" + t.error + "\t" + typeOf(real.getClass()) + "\t" + quote(message == null ? "" : message) + "\t" + at[0] + "\t" + at[1] + "\t[[" + mro + "],{" + more + "}]\n");
    return t.error;
  }
  /** File and line. The line that runs now knows it, except if nothing of ours runs: then the text of the exception does */
  static int[] whereOf(State s, Throwable e) {
    int k = s.cur.at, file = k > 0 && k < fileOf.length ? fileOf[k] : -1;
    int[] first = null;
    for (StackTraceElement q : e.getStackTrace()) {
      String n = q.getClassName();
      int i = n.indexOf('$');
      Integer f = fileNumber(n);
      if (f == null || q.getLineNumber() <= 0) continue;
      if (first == null) first = new int[] { f, q.getLineNumber() };
      if (file < 0) return first;
      int in = s.cur.site;                                     // a loop goes through a list, and the list was changed: this belongs to the line of the loop, not to the last line inside it
      if (f == file && in > 0 && in < lineOf.length && fileOf[in] == file && q.getLineNumber() >= lineOf[in] && q.getLineNumber() <= endOf[in]) return new int[] { f, q.getLineNumber() };
      if (f == file && q.getLineNumber() >= lineOf[k] && q.getLineNumber() <= endOf[k]) return new int[] { f, q.getLineNumber() };
    }
    return s.cur != s.top && file >= 0 ? new int[] { file, lineOf[k] } : first != null ? first : new int[] { -1, 0 };
  }

  // ---------------------------------------------------------------- objects: reading and writing their fields

  public static synchronized <T> T o(int k, T x) { if (busy) return x; State s = me(); if (x == null) s.nullThing = s.nullAt; s.cur.push(x); return x; }       // the thing before a point or a bracket
  public static synchronized int x(int i) { if (busy) return i; me().cur.push(i); return i; }     // the number between the brackets
  /** x.count += 1: what was there before */
  public static synchronized <T> T oo(int k, String name, T x) {
    if (busy) return x;
    State s = me();
    if (x == null) { s.nullThing = s.nullAt; return null; }
    s.cur.push(x);
    ev('a', k, ref(x) + "\t" + name + "\t" + field(x, name));
    return x;
  }
  public static synchronized int xo(int k, int i) {
    if (busy) return i;
    State s = me();
    Object a = s.cur.used > 0 ? s.cur.things[s.cur.used - 1] : null;
    s.cur.push(i);
    if (a != null && i >= 0 && i < Array.getLength(a)) { String w = cell(a, i); wasRead(a, Integer.toString(i), w); ev('a', k, ref(a) + "\t" + i + "\t" + w); }
    return i;
  }
  static String field(Object x, String name) {
    for (Class<?> c = x.getClass(); c != null; c = c.getSuperclass()) try { Field f = c.getDeclaredField(name); f.setAccessible(true); return read(f, x); } catch (ReflectiveOperationException | RuntimeException e) { /* further up */ }
    return "u";
  }
  /** obj.name was read. Does the diary know this value already? */
  static void wasRead(Object obj, String key, String w) {
    if (!isThing(obj)) return;
    word(obj);
    Thing t = find(obj, false);
    if (t == null || t.n == 0 || t.fields == null || t.box.equals("other")) return;
    String old = t.fields.get(key);
    if (w.equals(old) || (old == null && key.equals("length"))) return;
    if (t.fields.size() < 4096) t.fields.put(key, w);
    add((old == null ? "" : "U\n") + "o" + t.n + "\t" + key + "\t" + w + "\n");       // a place that was not in the part that we look at
  }
  static void got(State s, int k, Object obj, String key, String w) { wasRead(obj, key, w); if (w.equals("n")) s.nullAt = k; ev('a', k, ref(obj) + "\t" + key + "\t" + w); }
  static void set(int k, Object obj, String key, String w) {   // obj.name = … was done
    if (!isThing(obj)) return;
    word(obj);
    Thing t = find(obj, false);
    if (t == null || t.n == 0) return;
    add("W" + k + "\to" + t.n + "\n");                         // the next changes come from this place in the line
    if (t.fields == null || t.box.equals("other")) return;
    if (t.fields.containsKey(key) || t.fields.size() < 4096) t.fields.put(key, w);
    add("o" + t.n + "\t" + key + "\t" + w + "\n");
  }
  static void got(State s, int k, String w) { Object i = s.cur.pop(), a = s.cur.pop(); got(s, k, a, String.valueOf(i), w); }
  static void wrote(int k, String w, boolean named, String name) { State s = me(); Object i = named ? name : s.cur.pop(), a = s.cur.pop(); set(k, a, String.valueOf(i), w); }

  // ---------------------------------------------------------------- variables

  static void wrote(State s, int k, Object x, String w) {      // a name got a value
    int f = home[k];
    if (f >= 0) module(f);
    Call c = f >= 0 ? modules.get(f) : s.cur;
    if (c != null) c.put(names[k], x);
    ev('w', k, w);
  }

  // ---------------------------------------------------------------- the same for every type. A number must stay a number: an Integer is something else than an int

  // the value of a name
  public static synchronized <T> T v(int k, T x) { if (busy) return x; State s = me(); if (x == null) s.nullAt = k; ev('v', k, see(s, x)); return x; }
  public static synchronized int vI(int k, int x) { if (busy) return x; State s = me(); ev('v', k, word(x)); return x; }
  public static synchronized long vJ(int k, long x) { if (busy) return x; State s = me(); ev('v', k, word(x)); return x; }
  public static synchronized double vD(int k, double x) { if (busy) return x; State s = me(); ev('v', k, word(x)); return x; }
  public static synchronized boolean vZ(int k, boolean x) { if (busy) return x; State s = me(); ev('v', k, word(x)); return x; }
  public static synchronized char vC(int k, char x) { if (busy) return x; State s = me(); ev('v', k, word(x)); return x; }
  public static synchronized float vF(int k, float x) { if (busy) return x; State s = me(); ev('v', k, word(x)); return x; }
  public static synchronized byte vB(int k, byte x) { if (busy) return x; State s = me(); ev('v', k, word(x)); return x; }
  public static synchronized short vS(int k, short x) { if (busy) return x; State s = me(); ev('v', k, word(x)); return x; }
  // the result of a calculation
  public static synchronized <T> T e(int k, T x) { if (busy) return x; State s = me(); if (x == null) s.nullAt = 0; ev('v', k, word(x)); return x; }
  public static synchronized int eI(int k, int x) { if (busy) return x; me(); ev('v', k, word(x)); return x; }
  public static synchronized long eJ(int k, long x) { if (busy) return x; me(); ev('v', k, word(x)); return x; }
  public static synchronized double eD(int k, double x) { if (busy) return x; me(); ev('v', k, word(x)); return x; }
  public static synchronized boolean eZ(int k, boolean x) { if (busy) return x; me(); ev('v', k, word(x)); return x; }
  public static synchronized char eC(int k, char x) { if (busy) return x; me(); ev('v', k, word(x)); return x; }
  public static synchronized float eF(int k, float x) { if (busy) return x; me(); ev('v', k, word(x)); return x; }
  public static synchronized byte eB(int k, byte x) { if (busy) return x; me(); ev('v', k, word(x)); return x; }
  public static synchronized short eS(int k, short x) { if (busy) return x; me(); ev('v', k, word(x)); return x; }
  // what a function gave back
  public static synchronized <T> T r(int k, T x) { if (busy) return x; State s = me(); if (x == null) s.nullAt = k; done(s); ev('v', k, see(s, x)); return x; }
  public static synchronized int rI(int k, int x) { if (busy) return x; State s = me(); done(s); ev('v', k, word(x)); return x; }
  public static synchronized long rJ(int k, long x) { if (busy) return x; State s = me(); done(s); ev('v', k, word(x)); return x; }
  public static synchronized double rD(int k, double x) { if (busy) return x; State s = me(); done(s); ev('v', k, word(x)); return x; }
  public static synchronized boolean rZ(int k, boolean x) { if (busy) return x; State s = me(); done(s); ev('v', k, word(x)); return x; }
  public static synchronized char rC(int k, char x) { if (busy) return x; State s = me(); done(s); ev('v', k, word(x)); return x; }
  public static synchronized float rF(int k, float x) { if (busy) return x; State s = me(); done(s); ev('v', k, word(x)); return x; }
  public static synchronized byte rB(int k, byte x) { if (busy) return x; State s = me(); done(s); ev('v', k, word(x)); return x; }
  public static synchronized short rS(int k, short x) { if (busy) return x; State s = me(); done(s); ev('v', k, word(x)); return x; }
  // return x
  public static synchronized <T> T b(int k, T x) { if (busy) return x; State s = me(); ev('q', k, see(s, x)); return x; }
  public static synchronized int bI(int k, int x) { if (busy) return x; State s = me(); ev('q', k, word(x)); return x; }
  public static synchronized long bJ(int k, long x) { if (busy) return x; State s = me(); ev('q', k, word(x)); return x; }
  public static synchronized double bD(int k, double x) { if (busy) return x; State s = me(); ev('q', k, word(x)); return x; }
  public static synchronized boolean bZ(int k, boolean x) { if (busy) return x; State s = me(); ev('q', k, word(x)); return x; }
  public static synchronized char bC(int k, char x) { if (busy) return x; State s = me(); ev('q', k, word(x)); return x; }
  public static synchronized float bF(int k, float x) { if (busy) return x; State s = me(); ev('q', k, word(x)); return x; }
  public static synchronized byte bB(int k, byte x) { if (busy) return x; State s = me(); ev('q', k, word(x)); return x; }
  public static synchronized short bS(int k, short x) { if (busy) return x; State s = me(); ev('q', k, word(x)); return x; }
  // x = …
  public static synchronized <T> T w(int k, T x) { if (busy) return x; State s = me(); if (x == null) s.nullAt = 0; wrote(s, k, x, see(s, x)); return x; }
  public static synchronized int wI(int k, int x) { if (busy) return x; State s = me(); wrote(s, k, new Word(word(x)), word(x)); return x; }
  public static synchronized long wJ(int k, long x) { if (busy) return x; State s = me(); wrote(s, k, new Word(word(x)), word(x)); return x; }
  public static synchronized double wD(int k, double x) { if (busy) return x; State s = me(); wrote(s, k, new Word(word(x)), word(x)); return x; }
  public static synchronized boolean wZ(int k, boolean x) { if (busy) return x; State s = me(); wrote(s, k, new Word(word(x)), word(x)); return x; }
  public static synchronized char wC(int k, char x) { if (busy) return x; State s = me(); wrote(s, k, new Word(word(x)), word(x)); return x; }
  public static synchronized float wF(int k, float x) { if (busy) return x; State s = me(); wrote(s, k, new Word(word(x)), word(x)); return x; }
  public static synchronized byte wB(int k, byte x) { if (busy) return x; State s = me(); wrote(s, k, new Word(word(x)), word(x)); return x; }
  public static synchronized short wS(int k, short x) { if (busy) return x; State s = me(); wrote(s, k, new Word(word(x)), word(x)); return x; }
  // the first value of super(…): before() came first
  public static <T> T y(int k, T x) { return x; }
  public static int yI(int k, int x) { return x; }
  public static long yJ(int k, long x) { return x; }
  public static double yD(int k, double x) { return x; }
  public static boolean yZ(int k, boolean x) { return x; }
  public static char yC(int k, char x) { return x; }
  public static float yF(int k, float x) { return x; }
  public static byte yB(int k, byte x) { return x; }
  public static short yS(int k, short x) { return x; }
  // obj.name
  public static synchronized <T> T a(int k, String name, T x) { if (busy) return x; State s = me(); Object o = s.cur.pop(); got(s, k, o, name, see(s, x)); return x; }
  public static synchronized int aI(int k, String name, int x) { if (busy) return x; State s = me(); Object o = s.cur.pop(); got(s, k, o, name, word(x)); return x; }
  public static synchronized long aJ(int k, String name, long x) { if (busy) return x; State s = me(); Object o = s.cur.pop(); got(s, k, o, name, word(x)); return x; }
  public static synchronized double aD(int k, String name, double x) { if (busy) return x; State s = me(); Object o = s.cur.pop(); got(s, k, o, name, word(x)); return x; }
  public static synchronized boolean aZ(int k, String name, boolean x) { if (busy) return x; State s = me(); Object o = s.cur.pop(); got(s, k, o, name, word(x)); return x; }
  public static synchronized char aC(int k, String name, char x) { if (busy) return x; State s = me(); Object o = s.cur.pop(); got(s, k, o, name, word(x)); return x; }
  public static synchronized float aF(int k, String name, float x) { if (busy) return x; State s = me(); Object o = s.cur.pop(); got(s, k, o, name, word(x)); return x; }
  public static synchronized byte aB(int k, String name, byte x) { if (busy) return x; State s = me(); Object o = s.cur.pop(); got(s, k, o, name, word(x)); return x; }
  public static synchronized short aS(int k, String name, short x) { if (busy) return x; State s = me(); Object o = s.cur.pop(); got(s, k, o, name, word(x)); return x; }
  // name, and it is a field of this object
  public static synchronized <T> T at(int k, Object obj, String name, T x) { if (busy) return x; State s = me(); got(s, k, obj, name, see(s, x)); return x; }
  public static synchronized int atI(int k, Object obj, String name, int x) { if (busy) return x; State s = me(); got(s, k, obj, name, word(x)); return x; }
  public static synchronized long atJ(int k, Object obj, String name, long x) { if (busy) return x; State s = me(); got(s, k, obj, name, word(x)); return x; }
  public static synchronized double atD(int k, Object obj, String name, double x) { if (busy) return x; State s = me(); got(s, k, obj, name, word(x)); return x; }
  public static synchronized boolean atZ(int k, Object obj, String name, boolean x) { if (busy) return x; State s = me(); got(s, k, obj, name, word(x)); return x; }
  public static synchronized char atC(int k, Object obj, String name, char x) { if (busy) return x; State s = me(); got(s, k, obj, name, word(x)); return x; }
  public static synchronized float atF(int k, Object obj, String name, float x) { if (busy) return x; State s = me(); got(s, k, obj, name, word(x)); return x; }
  public static synchronized byte atB(int k, Object obj, String name, byte x) { if (busy) return x; State s = me(); got(s, k, obj, name, word(x)); return x; }
  public static synchronized short atS(int k, Object obj, String name, short x) { if (busy) return x; State s = me(); got(s, k, obj, name, word(x)); return x; }
  // a[i]
  public static synchronized <T> T i(int k, T x) { if (busy) return x; State s = me(); got(s, k, see(s, x)); return x; }
  public static synchronized int iI(int k, int x) { if (busy) return x; State s = me(); got(s, k, word(x)); return x; }
  public static synchronized long iJ(int k, long x) { if (busy) return x; State s = me(); got(s, k, word(x)); return x; }
  public static synchronized double iD(int k, double x) { if (busy) return x; State s = me(); got(s, k, word(x)); return x; }
  public static synchronized boolean iZ(int k, boolean x) { if (busy) return x; State s = me(); got(s, k, word(x)); return x; }
  public static synchronized char iC(int k, char x) { if (busy) return x; State s = me(); got(s, k, word(x)); return x; }
  public static synchronized float iF(int k, float x) { if (busy) return x; State s = me(); got(s, k, word(x)); return x; }
  public static synchronized byte iB(int k, byte x) { if (busy) return x; State s = me(); got(s, k, word(x)); return x; }
  public static synchronized short iS(int k, short x) { if (busy) return x; State s = me(); got(s, k, word(x)); return x; }
  // obj.name = …
  public static synchronized <T> T q(int k, String name, T x) { if (busy) return x; wrote(k, word(x), true, name); return x; }
  public static synchronized int qI(int k, String name, int x) { if (busy) return x; wrote(k, word(x), true, name); return x; }
  public static synchronized long qJ(int k, String name, long x) { if (busy) return x; wrote(k, word(x), true, name); return x; }
  public static synchronized double qD(int k, String name, double x) { if (busy) return x; wrote(k, word(x), true, name); return x; }
  public static synchronized boolean qZ(int k, String name, boolean x) { if (busy) return x; wrote(k, word(x), true, name); return x; }
  public static synchronized char qC(int k, String name, char x) { if (busy) return x; wrote(k, word(x), true, name); return x; }
  public static synchronized float qF(int k, String name, float x) { if (busy) return x; wrote(k, word(x), true, name); return x; }
  public static synchronized byte qB(int k, String name, byte x) { if (busy) return x; wrote(k, word(x), true, name); return x; }
  public static synchronized short qS(int k, String name, short x) { if (busy) return x; wrote(k, word(x), true, name); return x; }
  // this.name = …
  public static synchronized <T> T qt(int k, Object obj, String name, T x) { if (busy) return x; me(); set(k, obj, name, word(x)); return x; }
  public static synchronized int qtI(int k, Object obj, String name, int x) { if (busy) return x; me(); set(k, obj, name, word(x)); return x; }
  public static synchronized long qtJ(int k, Object obj, String name, long x) { if (busy) return x; me(); set(k, obj, name, word(x)); return x; }
  public static synchronized double qtD(int k, Object obj, String name, double x) { if (busy) return x; me(); set(k, obj, name, word(x)); return x; }
  public static synchronized boolean qtZ(int k, Object obj, String name, boolean x) { if (busy) return x; me(); set(k, obj, name, word(x)); return x; }
  public static synchronized char qtC(int k, Object obj, String name, char x) { if (busy) return x; me(); set(k, obj, name, word(x)); return x; }
  public static synchronized float qtF(int k, Object obj, String name, float x) { if (busy) return x; me(); set(k, obj, name, word(x)); return x; }
  public static synchronized byte qtB(int k, Object obj, String name, byte x) { if (busy) return x; me(); set(k, obj, name, word(x)); return x; }
  public static synchronized short qtS(int k, Object obj, String name, short x) { if (busy) return x; me(); set(k, obj, name, word(x)); return x; }
  // a[i] = …
  public static synchronized <T> T qi(int k, T x) { if (busy) return x; wrote(k, word(x), false, null); return x; }
  public static synchronized int qiI(int k, int x) { if (busy) return x; wrote(k, word(x), false, null); return x; }
  public static synchronized long qiJ(int k, long x) { if (busy) return x; wrote(k, word(x), false, null); return x; }
  public static synchronized double qiD(int k, double x) { if (busy) return x; wrote(k, word(x), false, null); return x; }
  public static synchronized boolean qiZ(int k, boolean x) { if (busy) return x; wrote(k, word(x), false, null); return x; }
  public static synchronized char qiC(int k, char x) { if (busy) return x; wrote(k, word(x), false, null); return x; }
  public static synchronized float qiF(int k, float x) { if (busy) return x; wrote(k, word(x), false, null); return x; }
  public static synchronized byte qiB(int k, byte x) { if (busy) return x; wrote(k, word(x), false, null); return x; }
  public static synchronized short qiS(int k, short x) { if (busy) return x; wrote(k, word(x), false, null); return x; }
  // x += …, x++: the place of the new value is k, of the calculation k + 1, of the old value k + 2
  public static synchronized <T> T u(int k, T old, T gives, T x) { if (busy) return gives; State s = me(); ev('v', k + 2, word(old)); ev('v', k + 1, word(x)); wrote(s, k, x, word(x)); return gives; }
  public static synchronized int uI(int k, int old, int gives, int x) { if (busy) return gives; State s = me(); ev('v', k + 2, word(old)); ev('v', k + 1, word(x)); wrote(s, k, new Word(word(x)), word(x)); return gives; }
  public static synchronized long uJ(int k, long old, long gives, long x) { if (busy) return gives; State s = me(); ev('v', k + 2, word(old)); ev('v', k + 1, word(x)); wrote(s, k, new Word(word(x)), word(x)); return gives; }
  public static synchronized double uD(int k, double old, double gives, double x) { if (busy) return gives; State s = me(); ev('v', k + 2, word(old)); ev('v', k + 1, word(x)); wrote(s, k, new Word(word(x)), word(x)); return gives; }
  public static synchronized boolean uZ(int k, boolean old, boolean gives, boolean x) { if (busy) return gives; State s = me(); ev('v', k + 2, word(old)); ev('v', k + 1, word(x)); wrote(s, k, new Word(word(x)), word(x)); return gives; }
  public static synchronized char uC(int k, char old, char gives, char x) { if (busy) return gives; State s = me(); ev('v', k + 2, word(old)); ev('v', k + 1, word(x)); wrote(s, k, new Word(word(x)), word(x)); return gives; }
  public static synchronized float uF(int k, float old, float gives, float x) { if (busy) return gives; State s = me(); ev('v', k + 2, word(old)); ev('v', k + 1, word(x)); wrote(s, k, new Word(word(x)), word(x)); return gives; }
  public static synchronized byte uB(int k, byte old, byte gives, byte x) { if (busy) return gives; State s = me(); ev('v', k + 2, word(old)); ev('v', k + 1, word(x)); wrote(s, k, new Word(word(x)), word(x)); return gives; }
  public static synchronized short uS(int k, short old, short gives, short x) { if (busy) return gives; State s = me(); ev('v', k + 2, word(old)); ev('v', k + 1, word(x)); wrote(s, k, new Word(word(x)), word(x)); return gives; }
  // the same for a field
  public static synchronized <T> T ut(int k, Object obj, String name, T old, T gives, T x) { if (busy) return gives; State s = me(); got(s, k + 2, obj, name, word(old)); ev('v', k + 1, word(x)); set(k, obj, name, word(x)); return gives; }
  public static synchronized int utI(int k, Object obj, String name, int old, int gives, int x) { if (busy) return gives; State s = me(); got(s, k + 2, obj, name, word(old)); ev('v', k + 1, word(x)); set(k, obj, name, word(x)); return gives; }
  public static synchronized long utJ(int k, Object obj, String name, long old, long gives, long x) { if (busy) return gives; State s = me(); got(s, k + 2, obj, name, word(old)); ev('v', k + 1, word(x)); set(k, obj, name, word(x)); return gives; }
  public static synchronized double utD(int k, Object obj, String name, double old, double gives, double x) { if (busy) return gives; State s = me(); got(s, k + 2, obj, name, word(old)); ev('v', k + 1, word(x)); set(k, obj, name, word(x)); return gives; }
  public static synchronized boolean utZ(int k, Object obj, String name, boolean old, boolean gives, boolean x) { if (busy) return gives; State s = me(); got(s, k + 2, obj, name, word(old)); ev('v', k + 1, word(x)); set(k, obj, name, word(x)); return gives; }
  public static synchronized char utC(int k, Object obj, String name, char old, char gives, char x) { if (busy) return gives; State s = me(); got(s, k + 2, obj, name, word(old)); ev('v', k + 1, word(x)); set(k, obj, name, word(x)); return gives; }
  public static synchronized float utF(int k, Object obj, String name, float old, float gives, float x) { if (busy) return gives; State s = me(); got(s, k + 2, obj, name, word(old)); ev('v', k + 1, word(x)); set(k, obj, name, word(x)); return gives; }
  public static synchronized byte utB(int k, Object obj, String name, byte old, byte gives, byte x) { if (busy) return gives; State s = me(); got(s, k + 2, obj, name, word(old)); ev('v', k + 1, word(x)); set(k, obj, name, word(x)); return gives; }
  public static synchronized short utS(int k, Object obj, String name, short old, short gives, short x) { if (busy) return gives; State s = me(); got(s, k + 2, obj, name, word(old)); ev('v', k + 1, word(x)); set(k, obj, name, word(x)); return gives; }
  // find(x).count += …
  public static synchronized <T> T uq(int k, String name, T gives) { if (busy) return gives; State s = me(); Object o = s.cur.pop(); String w = field(o, name); ev('v', k + 1, w); set(k, o, name, w); return gives; }
  public static synchronized int uqI(int k, String name, int gives) { if (busy) return gives; State s = me(); Object o = s.cur.pop(); String w = field(o, name); ev('v', k + 1, w); set(k, o, name, w); return gives; }
  public static synchronized long uqJ(int k, String name, long gives) { if (busy) return gives; State s = me(); Object o = s.cur.pop(); String w = field(o, name); ev('v', k + 1, w); set(k, o, name, w); return gives; }
  public static synchronized double uqD(int k, String name, double gives) { if (busy) return gives; State s = me(); Object o = s.cur.pop(); String w = field(o, name); ev('v', k + 1, w); set(k, o, name, w); return gives; }
  public static synchronized boolean uqZ(int k, String name, boolean gives) { if (busy) return gives; State s = me(); Object o = s.cur.pop(); String w = field(o, name); ev('v', k + 1, w); set(k, o, name, w); return gives; }
  public static synchronized char uqC(int k, String name, char gives) { if (busy) return gives; State s = me(); Object o = s.cur.pop(); String w = field(o, name); ev('v', k + 1, w); set(k, o, name, w); return gives; }
  public static synchronized float uqF(int k, String name, float gives) { if (busy) return gives; State s = me(); Object o = s.cur.pop(); String w = field(o, name); ev('v', k + 1, w); set(k, o, name, w); return gives; }
  public static synchronized byte uqB(int k, String name, byte gives) { if (busy) return gives; State s = me(); Object o = s.cur.pop(); String w = field(o, name); ev('v', k + 1, w); set(k, o, name, w); return gives; }
  public static synchronized short uqS(int k, String name, short gives) { if (busy) return gives; State s = me(); Object o = s.cur.pop(); String w = field(o, name); ev('v', k + 1, w); set(k, o, name, w); return gives; }
  // a[i] += …
  public static synchronized <T> T ui(int k, T gives) { if (busy) return gives; State s = me(); Object i = s.cur.pop(), a = s.cur.pop(); String w = cell(a, (Integer) i); ev('v', k + 1, w); set(k, a, i.toString(), w); return gives; }
  public static synchronized int uiI(int k, int gives) { if (busy) return gives; State s = me(); Object i = s.cur.pop(), a = s.cur.pop(); String w = cell(a, (Integer) i); ev('v', k + 1, w); set(k, a, i.toString(), w); return gives; }
  public static synchronized long uiJ(int k, long gives) { if (busy) return gives; State s = me(); Object i = s.cur.pop(), a = s.cur.pop(); String w = cell(a, (Integer) i); ev('v', k + 1, w); set(k, a, i.toString(), w); return gives; }
  public static synchronized double uiD(int k, double gives) { if (busy) return gives; State s = me(); Object i = s.cur.pop(), a = s.cur.pop(); String w = cell(a, (Integer) i); ev('v', k + 1, w); set(k, a, i.toString(), w); return gives; }
  public static synchronized boolean uiZ(int k, boolean gives) { if (busy) return gives; State s = me(); Object i = s.cur.pop(), a = s.cur.pop(); String w = cell(a, (Integer) i); ev('v', k + 1, w); set(k, a, i.toString(), w); return gives; }
  public static synchronized char uiC(int k, char gives) { if (busy) return gives; State s = me(); Object i = s.cur.pop(), a = s.cur.pop(); String w = cell(a, (Integer) i); ev('v', k + 1, w); set(k, a, i.toString(), w); return gives; }
  public static synchronized float uiF(int k, float gives) { if (busy) return gives; State s = me(); Object i = s.cur.pop(), a = s.cur.pop(); String w = cell(a, (Integer) i); ev('v', k + 1, w); set(k, a, i.toString(), w); return gives; }
  public static synchronized byte uiB(int k, byte gives) { if (busy) return gives; State s = me(); Object i = s.cur.pop(), a = s.cur.pop(); String w = cell(a, (Integer) i); ev('v', k + 1, w); set(k, a, i.toString(), w); return gives; }
  public static synchronized short uiS(int k, short gives) { if (busy) return gives; State s = me(); Object i = s.cur.pop(), a = s.cur.pop(); String w = cell(a, (Integer) i); ev('v', k + 1, w); set(k, a, i.toString(), w); return gives; }

  /** new int[] { … }: a new list */
  public static synchronized <T> T n(int k, T x) { if (busy) return x; State s = me(); s.cur.saw(x); ev('v', k, word(x)); return x; }

  // ---------------------------------------------------------------- a long run: the older part is thrown away. The new part begins with the calls that are open now

  static void restart(State s) {
    full = false;
    flush();
    try { tape.close(); Files.move(TAPE, FOLDER.resolve("run.tape.old"), StandardCopyOption.REPLACE_EXISTING); tape = new FileOutputStream(TAPE.toFile()); } catch (IOException e) { on = false; return; }
    part++; count = 0;
    add("R\n");
    for (Call m : modules.values()) { open(m); add("l" + m.id + "\t1\n"); }
    if (threads > 1) for (State q : states.values()) if (q != s && q.cur != q.top) { add("T" + q.n + "\n"); chain(q.cur, q.top); }
    if (threads > 1) add("T" + s.n + "\n");
    chain(s.cur, s.top);
  }
  static void chain(Call c, Call top) { if (c == null || c == top) return; chain(c.up, top); open(c); }
  static void open(Call c) {
    c.part = part;
    add("e" + c.id + "\t" + c.site + "\t" + (c.outer == null ? 0 : c.outer.id) + "\n");
    if (c.names != null) for (int i = 0; i < c.many; i++) { Object x = c.values[i]; String w = x instanceof Word ? ((Word) x).w : word(x); add("N" + c.names[i] + "\t" + w + "\n"); }
  }

  // ---------------------------------------------------------------- the beginning and the end

  /** Notes what the program prints, and prints it */
  static final class Tee extends OutputStream {
    final PrintStream to; final char letter; final Charset set;
    Tee(PrintStream to, char letter, Charset set) { this.to = to; this.letter = letter; this.set = set; }
    public void write(int b) { write(new byte[] { (byte) b }, 0, 1); }
    public void write(byte[] b, int from, int n) {
      synchronized (R.class) { if (!busy && n > 0) { me(); String t = new String(b, from, Math.min(n, 20000), set); for (int i = 0; i < t.length(); i += 2000) add(letter + quote(t.substring(i, Math.min(t.length(), i + 2000))) + "\n"); } }
      to.write(b, from, n); to.flush();
    }
    public void flush() { to.flush(); }
  }
  /** Tells the tool that the program waits for the keyboard */
  static final class Ear extends FilterInputStream {
    boolean told = false;
    Ear(InputStream in) { super(in); }
    void listen() { if (!told) { told = true; synchronized (R.class) { flush(); } write("run.reads", ""); } }
    public int read() throws IOException { listen(); return in.read(); }
    public int read(byte[] b, int from, int n) throws IOException { listen(); return in.read(b, from, n); }
  }
  static Charset charset(PrintStream p) { try { return (Charset) PrintStream.class.getMethod("charset").invoke(p); } catch (ReflectiveOperationException e) { return Charset.defaultCharset(); } }

  static void watch() {                                        // the tool stops the program when it takes too long
    Path stop = FOLDER.resolve("stop");
    for (;;) {
      try { Thread.sleep(50); } catch (InterruptedException e) { return; }
      if (System.nanoTime() - last > 100000000) synchronized (R.class) { if (on) flush(); }
      if (Files.exists(stop)) {
        StringBuilder all = new StringBuilder();
        blocked();
        for (Map.Entry<Thread, StackTraceElement[]> q : Thread.getAllStackTraces().entrySet()) { Thread t = q.getKey(); if (!t.isDaemon() && t.isAlive() && !t.getName().equals("DestroyJavaVM")) all.append(all.length() > 0 ? "," : "").append(quote(alive(t, q.getValue()))); }
        synchronized (R.class) { if (on) { add("!\n"); flush(); on = false; } }
        write("run.alive", "[" + all + "]");
        Runtime.getRuntime().halt(134);
      }
    }
  }
  /** Threads that wait for each other: [name, who has the lock that it needs, file, line] */
  static void blocked() {
    try {
      ThreadMXBean m = ManagementFactory.getThreadMXBean();
      long[] ids = m.findDeadlockedThreads();
      if (ids == null) return;
      List<String> all = new ArrayList<>();
      for (ThreadInfo i : m.getThreadInfo(ids, 100)) if (i != null) all.add("[" + quote(i.getThreadName()) + "," + quote(String.valueOf(i.getLockOwnerName())) + spot(i.getStackTrace()) + "]");
      write("run.locks", all.toString());
    } catch (RuntimeException | LinkageError e) { /* this Java does not tell */ }
  }
  /** The first line of the program itself in a list of calls: , number of the file, line */
  static String spot(StackTraceElement[] at) { for (StackTraceElement q : at) { Integer f = fileNumber(q.getClassName()); if (f != null) return "," + f + "," + q.getLineNumber(); } return ",-1,0"; }
  static Integer fileNumber(String c) { Integer f = classes.get(c); int i = c.indexOf('$'); return f == null && i > 0 ? classes.get(c.substring(0, i)) : f; }
  static String alive(Thread t, StackTraceElement[] at) { for (StackTraceElement q : at) if (q.getClassName().endsWith("ThreadPoolExecutor")) return "pool " + t.getName(); return "thread " + t.getName(); }

  static int number(String t) { return Integer.parseInt(t); }
  static void load() throws IOException {
    for (String l : Files.readAllLines(Path.of(System.getenv("CJ_NOTES")), StandardCharsets.UTF_8)) {
      String[] q = l.split("\t", -1);
      switch (q[0]) {
        case "size": { int n = number(q[1]) + 4, f = number(q[2]) + 1; names = new String[n]; home = new int[n]; Arrays.fill(home, -1); fileOf = new int[n]; Arrays.fill(fileOf, -1); lineOf = new int[n]; endOf = new int[n]; params = new String[n][]; because = new String[n]; moduleSite = new int[f]; constants = new String[f][0]; opened = new boolean[f]; break; }
        case "name": names[number(q[1])] = q[2]; home[number(q[1])] = number(q[3]); break;
        case "line": { int k = number(q[1]); fileOf[k] = number(q[2]); lineOf[k] = number(q[3]); endOf[k] = number(q[4]); break; }
        case "function": params[number(q[1])] = q.length > 2 && !q[2].isEmpty() ? q[2].split(",") : new String[0]; break;
        case "null": because[number(q[1])] = q[2]; break;
        case "module": moduleSite[number(q[1])] = number(q[2]); break;
        case "start": constants[number(q[1])] = Arrays.copyOfRange(q, 2, q.length); break;
        case "field": fields.put(q[1] + "." + q[2], number(q[3])); break;
        case "class": classes.put(q[1], number(q[2])); break;
        default:
      }
    }
  }
  static {
    long most = 2400000;
    try { most = Long.parseLong(System.getenv("CJ_EVENTS")); } catch (NumberFormatException e) { /* the normal number */ }
    HALF = FIRST ? most : Math.max(1000, most / 2);
    try { tape = new FileOutputStream(TAPE.toFile()); load(); } catch (IOException e) { on = false; }
    try { MESSAGE = Throwable.class.getDeclaredField("detailMessage"); MESSAGE.setAccessible(true); } catch (ReflectiveOperationException | RuntimeException e) { MESSAGE = null; }
    System.setOut(new PrintStream(new Tee(System.out, 'P', charset(System.out)), true, charset(System.out)));
    System.setErr(new PrintStream(new Tee(System.err, 'E', charset(System.err)), true, charset(System.err)));
    System.setIn(new Ear(System.in));
    Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
      synchronized (R.class) { State s = me(); int n = thrown(s, e); boolean main = t.getName().equals("main"); add((main ? "X" : "Y") + n + "\n"); flush(); }
      System.err.print("Exception in thread \"" + t.getName() + "\" ");
      e.printStackTrace(System.err);
    });
    Runtime.getRuntime().addShutdownHook(new Thread(null, () -> { synchronized (R.class) { flush(); } }, "cj"));       // with a name, so that Java does not count it: the first thread of the program stays "Thread-0"
    Thread w = new Thread(null, R::watch, "cj");
    w.setDaemon(true); w.start();
  }
}
