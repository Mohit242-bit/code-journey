// crash
import java.util.*;
public class StackEmpty {
  static boolean closed(String text) {
    Deque<Character> open = new ArrayDeque<>();
    for (char c : text.toCharArray()) {
      if (c == '(') open.push(c);
      if (c == ')') open.pop(); // CAUSE
    }
    return open.isEmpty();
  }
  public static void main(String[] args) {
    System.out.println(closed("(a)(b)"));
    System.out.println(closed("(a))"));
  }
}
