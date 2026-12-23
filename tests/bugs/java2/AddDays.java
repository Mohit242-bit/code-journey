// OUT "2024-03-03"
import java.time.LocalDate;
public class AddDays {
  static LocalDate due(LocalDate from, int days) {
    LocalDate d = from;
    d.plusDays(days); // CAUSE
    return d;
  }
  public static void main(String[] args) {
    System.out.println(due(LocalDate.of(2024, 2, 28), 4));
  }
}
