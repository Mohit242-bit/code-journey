// OUT "2.5"
import java.util.*;
public class StudentAverage {
  static double average(List<Integer> marks) {
    int sum = 0;
    for (int m : marks) {
      sum += m;
    }
    return sum / marks.size(); // CAUSE
  }
  public static void main(String[] args) {
    System.out.println(average(List.of(2, 3)));
  }
}
