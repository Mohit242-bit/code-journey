// OUT "warm"
public class TemperatureRange {
  static String name(int t) {
    if (t > 0) return "cold"; // CAUSE
    if (t > 15) return "warm";
    return "ice";
  }
  public static void main(String[] args) {
    System.out.println(name(20));
  }
}
