// OUT "110"
public class Money {
  static int cents(double euros) {
    return (int) (euros * 100); // CAUSE
  }
  public static void main(String[] args) {
    System.out.println(cents(1.1) == 110 ? cents(1.1) : cents(1.1));
    if (cents(4.35) != 435) System.out.println("bad " + cents(4.35));
  }
}
