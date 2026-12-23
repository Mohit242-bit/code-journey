// OUT "{a=2, b=1}"
import java.util.*;
public class WordCount {
  public static void main(String[] args) {
    Map<String, Integer> count = new TreeMap<>();
    for (String w : "a b a".split(" ")) {
      if (count.containsKey(w)) count.put(w, count.get(w) + 1);
      else count.put(w, 0); // CAUSE
    }
    System.out.println(count);
  }
}
