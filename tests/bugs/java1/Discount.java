// OUT "80.0"
public class Discount {
  static double price(double full, String kind) {
    double off = 0;
    if (kind.equals("student")) off = 0.2;
    if (kind.equals("senior")) off = 0.3;
    else off = 0; // CAUSE
    return full * (1 - off);
  }
  public static void main(String[] args) {
    System.out.println(price(100, "student"));
  }
}
