// crash
import java.time.LocalDate;
import java.util.*;
public class DateParse {
  static LocalDate latest(List<String> days) {
    LocalDate best = LocalDate.MIN;
    for (String d : days) {
      LocalDate x = LocalDate.parse(d);
      if (x.isAfter(best)) best = x;
    }
    return best;
  }
  public static void main(String[] args) {
    List<String> days = List.of("2024-05-01", "2024-13-02", "2024-06-30"); // CAUSE
    System.out.println(latest(days));
  }
}
