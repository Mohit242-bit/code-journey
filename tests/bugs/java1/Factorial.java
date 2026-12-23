// OUT "2432902008176640000"
public class Factorial {
  static long factorial(int n) {
    int result = 1; // CAUSE
    for (int i = 2; i <= n; i++) result *= i;
    return result;
  }
  public static void main(String[] args) {
    System.out.println(factorial(20));
  }
}
