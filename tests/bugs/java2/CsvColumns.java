// crash
import java.util.*;
public class CsvColumns {
  static List<Integer> column(String text, int k) {
    List<Integer> out = new ArrayList<>();
    for (String line : text.split("\n")) {
      String[] cells = line.split(",");
      out.add(Integer.parseInt(cells[k]));
    }
    return out;
  }
  public static void main(String[] args) {
    String text = "1,2,3\n4,5\n7,8,9"; // CAUSE
    System.out.println(column(text, 2));
  }
}
