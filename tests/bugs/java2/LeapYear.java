// OUT "false"
public class LeapYear {
  static boolean leap(int y) {
    return y % 4 == 0 || y % 100 != 0; // CAUSE
  }
  public static void main(String[] args) {
    System.out.println(leap(1900));
  }
}
