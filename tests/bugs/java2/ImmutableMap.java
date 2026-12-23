// crash
import java.util.*;
public class ImmutableMap {
  static Map<String, Integer> defaults() { return Collections.unmodifiableMap(new HashMap<>(Map.of("size", 3))); } // CAUSE
  static Map<String, Integer> with(Map<String, Integer> base, String k, int v) {
    base.put(k, v);
    return base;
  }
  public static void main(String[] args) {
    Map<String, Integer> m = with(defaults(), "color", 7);
    System.out.println(m.size());
  }
}
