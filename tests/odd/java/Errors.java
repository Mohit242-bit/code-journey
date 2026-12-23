import java.io.*;
import java.util.*;

class Errors {
  static class ShopError extends Exception { final int code; ShopError(String m, int code) { super(m); this.code = code; } ShopError(String m, Throwable why) { super(m, why); code = -1; } }
  static class Res implements AutoCloseable { final String n; Res(String n) { this.n = n; System.out.print("open " + n + " "); if (n.equals("bad")) throw new IllegalStateException("no " + n); } void use(boolean ok) throws ShopError { if (!ok) throw new ShopError("use " + n, 3); } public void close() throws IOException { System.out.print("close " + n + " "); if (n.startsWith("c")) throw new IOException("closing " + n); } }
  @SuppressWarnings("finally") static int odd() { try { return 1; } finally { return 2; } }
  static int order(StringBuilder b) { int x = 1; try { b.append("t"); return x; } finally { x = 5; b.append("f"); } }
  static String pass(int k) throws ShopError {
    try {
      if (k == 0) throw new ShopError("zero", 7);
      if (k == 1) return "" + "abc".charAt(9);
      if (k == 2) return ((Object) "s").toString() + (Integer) (Object) "s";
      if (k == 3) { int[] a = new int[2]; a[k] = 1; }
      if (k == 4) return Integer.toString(10 / (k - 4));
      if (k == 5) { String s = null; return s.trim(); }
      if (k == 6) { List.of(1).add(2); }
      if (k == 7) { List<Integer> l = new ArrayList<>(List.of(1, 2, 3)); for (Integer i : l) if (i == 1) l.remove(i); }
      if (k == 8) Integer.parseInt("12a");
      if (k == 9) Objects.requireNonNull(null, "nothing here");
      if (k == 10) new ArrayDeque<Integer>().pop();
      if (k == 11) { Object[] o = new String[1]; o[0] = 1; }
      if (k == 12) throw new ShopError("wrapped", new RuntimeException("inside"));
      if (k == 13) deep(0);
      if (k == 14) { Integer n = new HashMap<String, Integer>().get("x"); int m = n; }
      if (k == 15) throw null;
      if (k == 16) { int[] big = new int[k - 17]; }
      if (k == 17) new Scanner("abc").nextInt();
      if (k == 18) return Thread.State.valueOf("SLEEPY").name();
      return "fine " + k;
    } catch (StringIndexOutOfBoundsException | ArithmeticException e) { return "caught " + e.getClass().getSimpleName() + " " + e.getMessage(); } catch (ShopError e) { if (e.code < 0) return e.getMessage() + " <- " + e.getCause().getMessage(); throw e; } catch (RuntimeException e) { return e.getClass().getName() + ": " + (e.getMessage() == null ? "-" : e.getMessage().replaceAll("\\(.*", "")); } catch (StackOverflowError e) { return "too deep"; } finally { System.out.print("~"); }
  }
  static int deep(int n) { return deep(n + 1) + 1; }
  public static void main(String[] args) throws Exception {
    for (int k = 0; k < 20; k++) try { System.out.println(pass(k)); } catch (ShopError e) { System.out.println("ShopError " + e.code + " " + e); }
    System.out.println(odd()); StringBuilder b = new StringBuilder(); System.out.println(order(b) + " " + b);
    try (Res a = new Res("a"); Res c = new Res("c")) { a.use(true); c.use(false); } catch (ShopError e) { System.out.println(e.getMessage() + " " + e.getSuppressed().length + e.getSuppressed()[0].getMessage()); } catch (IOException e) { System.out.println("io"); }
    try (Res a = new Res("x"); Res c = new Res("bad")) { System.out.println("never"); } catch (Exception e) { System.out.println(e); }
    Res shared = new Res("s"); try (shared) { shared.use(true); System.out.println("used"); } finally { System.out.println("done"); }
    StackTraceElement[] st = new Throwable().getStackTrace(); System.out.println(st.length + st[0].getMethodName() + ":" + st[0].getLineNumber() + st[0].getFileName());
    try { throw new Error("an error"); } catch (Throwable t) { StringWriter w = new StringWriter(); t.printStackTrace(new PrintWriter(w)); System.out.print(w); } label: { if (b.length() > 0) break label; System.out.println("not here"); }
    Thread t = new Thread(() -> { throw new IllegalStateException("in a thread"); }); t.setUncaughtExceptionHandler((th, e) -> System.out.println("handler: " + e.getMessage())); t.start(); t.join(); System.err.println("to err"); Runtime.getRuntime().addShutdownHook(new Thread(() -> System.out.println("the very end")));
  }
}
