// OUT "42.5"
public class Percent {
  static double percent(int part, int all) {
    return part / all * 100; // CAUSE
  }
  public static void main(String[] args) {
    int yes = 17, all = 40;
    double p = percent(yes, all);
    System.out.println(p);
  }
}
