// hang
public class CountDown {
  static int steps(int n) {
    int k = 0;
    while (n != 0) {
      n -= 2; // CAUSE
      k++;
      if (n < -1000000) n = 7;
    }
    return k;
  }
  public static void main(String[] args) {
    System.out.println(steps(7));
  }
}
