// OUT "12"
public class EnumPrice {
  enum Size {
    SMALL(3), MEDIUM(5), LARGE(5); // CAUSE
    final int price;
    Size(int price) { this.price = price; }
  }
  static int total(Size... all) {
    int sum = 0;
    for (Size s : all) sum += s.price;
    return sum;
  }
  public static void main(String[] args) {
    System.out.println(total(Size.LARGE, Size.MEDIUM));
  }
}
