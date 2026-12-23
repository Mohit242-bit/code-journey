// crash
public class ArgsMissing {
  static int port(String[] args) {
    return Integer.parseInt(args[0]); // CAUSE
  }
  public static void main(String[] args) {
    System.out.println("port " + port(args));
  }
}
