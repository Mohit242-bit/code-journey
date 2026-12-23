// OUT "[2, 3]"
import java.util.*;
public class SharedList {
  static List<Integer> without(List<Integer> all, int x) {
    List<Integer> out = all; // CAUSE
    out.remove(Integer.valueOf(x));
    return out;
  }
  public static void main(String[] args) {
    List<Integer> all = new ArrayList<>(List.of(1, 2, 3));
    List<Integer> a = without(all, 1);
    List<Integer> b = without(all, 2);
    System.out.println(a);
  }
}
