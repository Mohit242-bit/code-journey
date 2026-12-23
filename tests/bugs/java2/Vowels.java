// OUT "3"
public class Vowels {
  static int count(String s) {
    int n = 0;
    for (char c : s.toCharArray()) {
      if ("aeiou".indexOf(c) > 0) n++; // CAUSE
    }
    return n;
  }
  public static void main(String[] args) {
    System.out.println(count("banana"));
  }
}
