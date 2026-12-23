// OUT "0"
public class ShippingCost {
  static int cost(int total) {
    int cost = 5;
    if (total >= 50) cost = 0;
    if (total >= 20) cost = 3; // CAUSE
    return cost;
  }
  public static void main(String[] args) {
    System.out.println(cost(60));
  }
}
