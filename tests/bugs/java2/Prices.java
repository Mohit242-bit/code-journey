// OUT "[2, 10, 33]"
import java.util.*;
public class Prices {
  public static void main(String[] args) {
    List<String> prices = new ArrayList<>(List.of("33", "10", "2"));
    Collections.sort(prices); // CAUSE
    System.out.println(prices);
  }
}
