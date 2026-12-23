// OUT "27.5"
import java.util.*;
public class CartTotal {
  record Line(String what, double price, int count) {
    double total() { return price + count; } // CAUSE
  }
  public static void main(String[] args) {
    List<Line> cart = new ArrayList<>();
    cart.add(new Line("tea", 2.5, 3));
    cart.add(new Line("cup", 10, 2));
    double sum = 0;
    for (Line l : cart) sum += l.total();
    System.out.println(sum);
  }
}
