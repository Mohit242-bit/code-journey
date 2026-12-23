// crash
import java.util.*;
public class HeaderLine {
  public static void main(String[] args) {
    String[] lines = "name,age\nann,31\nbob,25".split("\n");
    int sum = 0;
    for (int i = 0; i < lines.length; i++) { // CAUSE
      sum += Integer.parseInt(lines[i].split(",")[1]);
    }
    System.out.println(sum);
  }
}
