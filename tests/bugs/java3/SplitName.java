// crash
public class SplitName {
  static String initials(String name) {
    String[] parts = name.split(" ");
    return parts[0].substring(0, 1) + parts[1].substring(0, 1);
  }
  public static void main(String[] args) {
    String[] people = { "Ann Lee", "Bob" }; // CAUSE
    for (String p : people) System.out.println(initials(p));
  }
}
