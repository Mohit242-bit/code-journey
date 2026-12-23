// crash
import java.util.*;
public class Registry {
  static final Registry INSTANCE = new Registry(); // CAUSE
  static final Map<String, String> NAMES = new HashMap<>();
  Registry() { NAMES.put("self", "registry"); }
  public static void main(String[] args) {
    System.out.println(INSTANCE != null);
  }
}
