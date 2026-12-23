// OUT "HELLO"
public class StringNotChanged {
  static String clean(String s) {
    s = s.trim();
    s.toUpperCase(); // CAUSE
    return s;
  }
  public static void main(String[] args) {
    System.out.println(clean("  hello "));
  }
}
