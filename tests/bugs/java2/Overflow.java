// OUT "3000000000"
public class Overflow {
  static long area(int w, int h) {
    return w * h; // CAUSE
  }
  public static void main(String[] args) {
    System.out.println(area(60000, 50000));
  }
}
