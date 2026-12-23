// OUT "same"
import java.util.*;
public class IntCompare {
  public static void main(String[] args) {
    List<Integer> a = List.of(1000, 5), b = List.of(1000, 5);
    boolean same = true;
    for (int i = 0; i < a.size(); i++) {
      if (a.get(i) != b.get(i)) same = false; // CAUSE
    }
    System.out.println(same ? "same" : "different");
  }
}
