// crash
import java.util.Arrays;
public class Transpose {
  static int[][] turn(int[][] m) {
    int[][] out = new int[m.length][m[0].length]; // CAUSE
    for (int r = 0; r < m.length; r++)
      for (int c = 0; c < m[0].length; c++)
        out[c][r] = m[r][c];
    return out;
  }
  public static void main(String[] args) {
    System.out.println(Arrays.deepToString(turn(new int[][] { { 1, 2, 3 }, { 4, 5, 6 } })));
  }
}
