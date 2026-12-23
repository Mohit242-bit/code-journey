// crash
public class Grid {
  static int[][] make(int rows, int cols) {
    return new int[cols][rows]; // CAUSE
  }
  public static void main(String[] args) {
    int[][] g = make(2, 4);
    for (int r = 0; r < 2; r++)
      for (int c = 0; c < 4; c++)
        g[r][c] = r * c;
    System.out.println(g[1][3]);
  }
}
