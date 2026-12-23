// OUT "welcome"
import java.util.*;
public class SameText {
  static boolean check(String given, String real) {
    return given == real; // CAUSE
  }
  public static void main(String[] args) {
    String real = "tea" + 5;
    String given = String.join("", "tea", "5");
    if (check(given, real)) System.out.println("welcome");
    else System.out.println("wrong");
  }
}
