// OUT "[3, 1, 2]"
import java.util.Arrays;
public class CopyArray {
  static int[] sorted(int[] a) {
    int[] b = a; // CAUSE
    Arrays.sort(b);
    return b;
  }
  public static void main(String[] args) {
    int[] first = { 3, 1, 2 };
    int[] s = sorted(first);
    System.out.println(Arrays.toString(first));
  }
}
