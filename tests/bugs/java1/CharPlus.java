// OUT "BCD"
public class CharPlus {
  static String shift(String s) {
    String out = "";
    for (char c : s.toCharArray()) out += c + 1; // CAUSE
    return out;
  }
  public static void main(String[] args) {
    System.out.println(shift("ABC"));
  }
}
