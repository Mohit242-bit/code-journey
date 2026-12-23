import java.util.*;

public class Modern {
  sealed interface Expr permits Num, Add, Mul, Neg { }
  record Num(double v) implements Expr { }
  record Add(Expr l, Expr r) implements Expr { }
  record Mul(Expr l, Expr r) implements Expr { }
  record Neg(Expr e) implements Expr { }
  static double eval(Expr e) { return switch (e) { case Num n -> n.v(); case Add(Expr l, Expr r) -> eval(l) + eval(r); case Mul(Num(double a), Num(var b)) -> a * b; case Mul m -> eval(m.l()) * eval(m.r()); case Neg(var x) -> -eval(x); }; }
  enum Op implements java.util.function.IntBinaryOperator {
    PLUS("+") { public int applyAsInt(int a, int b) { return a + b; } }, TIMES("*") { public int applyAsInt(int a, int b) { return a * b; } };
    final String sign; private static final Map<String, Op> BY = new HashMap<>(); static { for (Op o : values()) BY.put(o.sign, o); }
    Op(String sign) { this.sign = sign; } static Op of(String s) { return BY.get(s); }
  }
  enum Level { LOW, MID, HIGH; Level next() { return values()[(ordinal() + 1) % values().length]; } }
  record Point(int x, int y) { static final Point ZERO = new Point(0, 0); Point { if (x < -100) throw new IllegalArgumentException("too far"); } Point(int both) { this(both, both); } double far() { return Math.hypot(x, y); } Point plus(Point o) { return new Point(x + o.x, y + o.y()); } }
  record Pair<A, B>(A a, B b) { <C> Pair<A, C> with(C c) { return new Pair<>(a, c); } }
  static String kind(Object o) {
    if (o instanceof Integer i && i > 10) return "big " + i; else if (o instanceof String s && !s.isEmpty() && s.charAt(0) == 'x') return "x-word " + s.length();
    if (!(o instanceof Point p)) return "other"; return "point " + p.x();
  }
  static int days(int month, boolean leap) { return switch (month) { case 4, 6, 9, 11 -> 30; case 2 -> { if (leap) yield 29; yield 28; } default -> { if (month < 1 || month > 12) throw new IllegalArgumentException("month " + month); yield 31; } }; }
  static String old(int k) { String out = ""; switch (k) { case 1: out += "one "; case 2: out += "two "; break; case 3: { out += "three"; break; } default: out += "many"; } return out; }
  static String day(String d) { switch (d) { case "sat", "sun" -> { return "free"; } case "fri" -> d = d + "!"; default -> { } } return d; }
  public static void main(String... args) {
    System.out.println(eval(new Add(new Num(2), new Mul(new Num(3), new Neg(new Num(4))))) + eval(new Mul(new Num(2), new Num(8))));
    System.out.println(Op.of("*").applyAsInt(6, 7) + Op.valueOf("PLUS").applyAsInt(1, 2) + Op.TIMES.getClass().getName().length() + " " + Op.PLUS.getDeclaringClass().getSimpleName());
    Level l = Level.HIGH; for (int i = 0; i < 4; i++) { l = l.next(); System.out.print(l + (l.compareTo(Level.MID) >= 0 ? "+ " : " ")); } System.out.println();
    Point p = new Point(3).plus(Point.ZERO).plus(new Point(1, -4)); System.out.println(p + " " + p.far() + " " + p.equals(new Point(4, -1)) + (p.hashCode() == new Point(4, -1).hashCode()));
    System.out.println(kind(5) + kind(50) + kind("xyz") + kind("") + kind(p)); var pair = new Pair<>("k", 1).with(List.of(2.5)); System.out.println(pair + " " + pair.b().get(0));
    for (int m : new int[] { 1, 2, 4, 12 }) System.out.print(days(m, m == 2) + " "); try { days(13, false); } catch (IllegalArgumentException e) { System.out.println(e.getMessage()); }
    for (int k = 0; k < 5; k++) System.out.print(old(k) + ";"); System.out.println(day("sun") + day("fri") + day("mon"));
    String block = """
        Dear "reader",
          this has \"""three\""" quotes, a tab\t| and no end\
         of line.
        """; System.out.print(block); var text = "über straße 😀 ñ"; System.out.println(text.toUpperCase(Locale.ROOT) + text.length() + text.codePointCount(0, text.length()));
    int day = 3; String name = switch (day) { case 1: yield "one"; case 3: System.out.print("(three) "); default: yield "rest"; }; System.out.println(name);
    Object o = 7L; String s = switch (o) { case Integer i when i > 5 -> "int"; case Long n when n > 5 -> "long " + (n + 1); case null, default -> "?"; }; System.out.println(s); int \u0061bc = 4; System.out.println(abc);
  }
}
