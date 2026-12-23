// crash
public class LastItem {
  public static void main(String[] args) {
    String[] names = { "Ann", "Bob", "Cid" };
    int longest = 0;
    for (int i = 0; i <= names.length; i++) { // CAUSE
      if (names[i].length() > longest) longest = names[i].length();
    }
    System.out.println(longest);
  }
}
