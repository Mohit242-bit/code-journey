// crash
public class Average {
  static int average(int[] marks) {
    int sum = 0;
    for (int m : marks) sum += m;
    return sum / marks.length;
  }
  static int[] passed(int[] marks, int limit) {
    int n = 0;
    for (int m : marks) if (m > limit) n++;
    int[] out = new int[n];
    int k = 0;
    for (int m : marks) if (m > limit) out[k++] = m;
    return out;
  }
  public static void main(String[] args) {
    int[] marks = { 12, 15, 9 };
    int limit = 50; // CAUSE
    System.out.println(average(passed(marks, limit)));
  }
}
