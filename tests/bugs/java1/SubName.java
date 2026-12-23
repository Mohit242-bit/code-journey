// crash
public class SubName {
  static String first(String full) {
    int at = full.indexOf(' ');
    return full.substring(0, at);
  }
  public static void main(String[] args) {
    String[] people = { "Ann Lee", "Bob Ray", "Cher" }; // CAUSE
    for (String p : people) System.out.println(first(p));
  }
}
