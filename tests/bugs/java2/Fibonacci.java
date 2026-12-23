// OUT "55"
public class Fibonacci {
  static int fib(int n) {
    int a = 0, b = 1;
    for (int i = 0; i <= n; i++) { // CAUSE
      int next = a + b;
      a = b;
      b = next;
    }
    return a;
  }
  public static void main(String[] args) {
    System.out.println(fib(10));
  }
}
