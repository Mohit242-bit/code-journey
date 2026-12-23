// OUT "20.0"
public class Temperature {
  static double toCelsius(double f) {
    return (f - 32) * (5 / 9); // CAUSE
  }
  public static void main(String[] args) {
    System.out.println(toCelsius(68));
  }
}
