// OUT "two"
public class NoBreak {
  static String word(int n) {
    String out;
    switch (n) {
      case 1: out = "one"; break;
      case 2: out = "two"; // CAUSE
      case 3: out = "three"; break;
      default: out = "many";
    }
    return out;
  }
  public static void main(String[] args) {
    System.out.println(word(2));
  }
}
