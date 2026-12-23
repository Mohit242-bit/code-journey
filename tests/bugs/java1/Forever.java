// hang
public class Forever {
  static int steps(int n) {
    int steps = 0;
    while (n != 1) {
      if (n % 2 == 0) n = n / 2;
      else n = 3 * n - 1; // CAUSE
      steps++;
    }
    return steps;
  }
  public static void main(String[] args) {
    System.out.println(steps(5));
  }
}
