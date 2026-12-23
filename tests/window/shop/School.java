import java.util.*;

public class School {
  static int average(List<Integer> marks) {
    int sum = 0;
    for (int m : marks) sum += m;
    return sum / marks.size();
  }

  public static void main(String[] args) {
    Map<String, List<Integer>> classes = new LinkedHashMap<>();
    classes.put("1a", List.of(2, 3, 1));
    classes.put("1b", List.of());
    for (String name : classes.keySet()) {
      System.out.println(name + " " + average(classes.get(name)));
    }
  }
}
