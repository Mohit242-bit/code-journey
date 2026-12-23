// OUT "1 2"
public class StaticCount {
  static class Counter {
    static int n = 0; // CAUSE
    void up() { n++; }
    int get() { return n; }
  }
  public static void main(String[] args) {
    Counter a = new Counter(), b = new Counter();
    a.up();
    b.up();
    b.up();
    System.out.println(a.get() + " " + b.get());
  }
}
