// OUT "[1, 2, 5, 9]"
import java.util.Arrays;
public class BubbleSort {
  static void sort(int[] a) {
    for (int i = 0; i < a.length - 1; i++)
      for (int j = 0; j < a.length - 1 - i; j++)
        if (a[j] > a[j + 1]) {
          a[j] = a[j + 1]; // CAUSE
          a[j + 1] = a[j];
        }
  }
  public static void main(String[] args) {
    int[] a = { 5, 2, 9, 1 };
    sort(a);
    System.out.println(Arrays.toString(a));
  }
}
