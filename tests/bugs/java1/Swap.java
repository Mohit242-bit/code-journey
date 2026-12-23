// OUT "2 1"
public class Swap {
  static void swap(int a, int b) { // CAUSE
    int t = a;
    a = b; // CAUSE
    b = t;
  }
  public static void main(String[] args) {
    int x = 1, y = 2;
    swap(x, y);
    System.out.println(x + " " + y);
  }
}
