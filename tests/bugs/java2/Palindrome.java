// OUT "true"
public class Palindrome {
  static boolean check(String s) {
    String back = "";
    for (int i = s.length() - 1; i > 0; i--) { // CAUSE
      back += s.charAt(i);
    }
    return back.equals(s);
  }
  public static void main(String[] args) {
    System.out.println(check("level"));
  }
}
