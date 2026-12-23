// OUT "19"
public class Matrix {
  static int[][] multiply(int[][] a, int[][] b) {
    int n = a.length;
    int[][] c = new int[n][n];
    for (int i = 0; i < n; i++)
      for (int j = 0; j < n; j++)
        for (int k = 0; k < n; k++)
          c[i][j] = a[i][k] * b[k][j]; // CAUSE
    return c;
  }
  public static void main(String[] args) {
    int[][] a = { { 1, 2 }, { 3, 4 } }, b = { { 5, 6 }, { 7, 8 } };
    System.out.println(multiply(a, b)[0][0]);
  }
}
