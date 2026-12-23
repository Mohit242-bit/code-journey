// OUT "7"
public class Swallowed {
  static int read(String s) {
    try {
      return Integer.parseInt(s);
    } catch (NumberFormatException e) {
      return 0; // CAUSE
    }
  }
  public static void main(String[] args) {
    String[] input = { "3", "4 " };
    int sum = 0;
    for (String s : input) sum += read(s);
    System.out.println(sum);
  }
}
