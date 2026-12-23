// crash
public class Validate {
  static class Order {
    final int amount;
    Order(int amount) {
      if (amount <= 0) throw new IllegalArgumentException("amount must be more than 0");
      this.amount = amount;
    }
  }
  static int boxes(int things, int perBox) {
    return things / perBox; // CAUSE
  }
  public static void main(String[] args) {
    Order big = new Order(boxes(100, 12));
    Order small = new Order(boxes(5, 12));
    System.out.println(big.amount + small.amount);
  }
}
