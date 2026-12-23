// crash
import java.util.*;
public class RemoveInLoop {
  public static void main(String[] args) {
    List<String> names = new ArrayList<>(List.of("Ann", "Bob", "Al", "Cid"));
    for (String n : names) {
      if (n.startsWith("A")) {
        names.remove(n); // CAUSE
      }
    }
    System.out.println(names);
  }
}
