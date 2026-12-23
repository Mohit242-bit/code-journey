// OUT "-3"
public class MaxValue {
  static int max(int[] a) {
    int best = 0; // CAUSE
    for (int x : a) {
      if (x > best) best = x;
    }
    return best;
  }
  public static void main(String[] args) {
    System.out.println(max(new int[] { -7, -3, -9 }));
  }
}
