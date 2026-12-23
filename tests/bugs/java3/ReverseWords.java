// OUT "c b a"
public class ReverseWords {
  static String reverse(String text) {
    String[] parts = text.split(" ");
    String out = "";
    for (int i = parts.length - 1; i > 0; i--) { // CAUSE
      out += parts[i] + " ";
    }
    return out.trim();
  }
  public static void main(String[] args) {
    System.out.println(reverse("a b c"));
  }
}
