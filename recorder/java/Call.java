package _cj_;

/** One call of a function. The changed text of the program holds it in a variable */
public final class Call {
  final int id, site; final Call up, outer;
  int at, broke, open, part; boolean bad;
  String[] names; Object[] values; int many;                   // the variables: a long run needs them, when its beginning is thrown away
  Object[] things = NONE; int used = 0;                        // the object before a point, the number between the brackets
  Object[] seen = NONE; int looked = 0;                        // the lists and objects that this line read
  static final Object[] NONE = new Object[0];
  Call(int id, Call up, int site, Call outer) { this.id = id; this.up = up; this.site = site; this.outer = outer; }
  void put(String name, Object x) {
    if (name == null) return;
    if (names == null) { names = new String[4]; values = new Object[4]; }
    for (int i = 0; i < many; i++) if (names[i].equals(name)) { values[i] = x; return; }
    if (many == names.length) { names = java.util.Arrays.copyOf(names, many * 2); values = java.util.Arrays.copyOf(values, many * 2); }
    names[many] = name; values[many++] = x;
  }
  void push(Object x) { if (used == things.length) things = java.util.Arrays.copyOf(things, used * 2 + 8); things[used++] = x; }
  Object pop() { if (used == 0) return null; Object x = things[--used]; things[used] = null; return x; }
  void saw(Object x) { if (looked == seen.length) { if (looked < 16) seen = java.util.Arrays.copyOf(seen, 16); else System.arraycopy(seen, 4, seen, 0, looked -= 4); } seen[looked++] = x; }
  void clear() { while (used > 0) things[--used] = null; while (looked > 0) seen[--looked] = null; }
}
