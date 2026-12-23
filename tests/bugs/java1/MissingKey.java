// crash
import java.util.*;
public class MissingKey {
  static Map<String, Integer> prices = new HashMap<>();
  static void fill() {
    prices.put("tea", 3);
    prices.put("Milk", 2); // CAUSE
    prices.put("bread", 4);
  }
  static int total(List<String> cart) {
    int sum = 0;
    for (String item : cart) {
      int price = prices.get(item);
      sum += price;
    }
    return sum;
  }
  public static void main(String[] args) {
    fill();
    System.out.println(total(List.of("tea", "milk")));
  }
}
