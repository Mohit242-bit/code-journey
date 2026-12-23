import java.util.*;

public class Reading {
  public static void main(String[] args) {
    Scanner in = new Scanner(System.in);
    System.out.print("How many? ");
    int n = in.nextInt(), all = 0;
    for (int i = 0; i < n; i++) { int a = in.nextInt(); int b = in.nextInt(); all += a * b; System.out.println(a + " times " + b + " is " + a * b); }
    in.nextLine();
    String rest = in.nextLine();
    System.out.println(all + " [" + rest + "] " + in.hasNext());
    for (String a : args) System.out.println(a.length() + a);
  }
}
