// hang
public class BinarySearch {
  static int find(int[] a, int x) {
    int lo = 0, hi = a.length - 1;
    while (lo <= hi) {
      int mid = (lo + hi) / 2;
      if (a[mid] == x) return mid;
      if (a[mid] < x) lo = mid; // CAUSE
      else hi = mid - 1;
    }
    return -1;
  }
  public static void main(String[] args) {
    System.out.println(find(new int[] { 1, 4, 7, 9 }, 10));
  }
}
