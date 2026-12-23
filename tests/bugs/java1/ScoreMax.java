// OUT "-3"
public class ScoreMax {
  static int max(int[] a) {
    int best = 0; // CAUSE
    for (int x : a) if (x > best) best = x;
    return best;
  }
  public static void main(String[] args) {
    int[] cold = { -7, -3, -12 };
    System.out.println(max(cold));
  }
}
