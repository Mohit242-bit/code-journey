// OUT "Average: 21.5"
public class Celsius {
  public static void main(String[] args) {
    int[] temps = { 21, 22 };
    int sum = 0;
    for (int t : temps) sum += t;
    double avg = sum / temps.length; // CAUSE
    System.out.println("Average: " + avg);
  }
}
