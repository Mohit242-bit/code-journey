// crash
import java.util.*;
public class OrderTotal {
  static final Map<String, Double> PRICES = new HashMap<>();
  static double total(List<String> order) {
    double sum = 0;
    for (String name : order) {
      sum += PRICES.get(name);
    }
    return sum;
  }
  public static void main(String[] args) {
    PRICES.put("tea", 2.5);
    PRICES.put("cake", 4.0);
    System.out.println(total(List.of("tea", "cake")));
    System.out.println(total(List.of("tea", "juice"))); // CAUSE
  }
}
