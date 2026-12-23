// crash
import java.util.*;
public class ListOf {
  static List<Integer> start() {
    return List.of(1, 2, 3); // CAUSE
  }
  public static void main(String[] args) {
    List<Integer> all = start();
    int next = all.get(all.size() - 1) + 1;
    all.add(next);
    System.out.println(all);
  }
}
