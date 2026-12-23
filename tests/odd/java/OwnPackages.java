import shop.*;
import shop.util.Money;
import static shop.util.Money.*;

public class OwnPackages {
  public static void main(String[] args) {
    Till till = new Till("one"); till.sell("tea", 3); till.sell("cup", 2).sell("tea", 1);
    System.out.println(till + " " + till.total() + " " + Money.made + " " + cents(3.5) + RATE); till.each((n, k) -> System.out.println(n + k)); System.out.println(Second.word());
  }
}
class Second { static String word() { return "second " + new Till("x").hashCode(); } }
