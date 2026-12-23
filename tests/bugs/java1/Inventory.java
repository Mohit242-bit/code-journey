// crash
import java.util.*;
public class Inventory {
  static class Shelf {
    private final Map<String, List<String>> things = new HashMap<>();
    void open(String name) { things.put(name, new ArrayList<>()); }
    void put(String shelf, String thing) { things.get(shelf).add(thing); }
    int size(String shelf) { return things.get(shelf).size(); }
  }
  public static void main(String[] args) {
    Shelf s = new Shelf();
    s.open("top");
    s.open("botom"); // CAUSE
    s.put("top", "cup");
    s.put("bottom", "pan");
    System.out.println(s.size("top"));
  }
}
