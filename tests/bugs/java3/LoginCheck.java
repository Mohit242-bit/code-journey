// OUT "true"
import java.util.*;
public class LoginCheck {
  private final Map<String, String> users = new HashMap<>();
  void add(String name, String pass) { users.put(name, pass); }
  boolean check(String name, String pass) {
    String saved = users.get(name);
    return saved == pass; // CAUSE
  }
  public static void main(String[] args) {
    LoginCheck c = new LoginCheck();
    c.add("ann", "abc");
    System.out.println(c.check("ann", new StringBuilder("abc").toString()));
  }
}
