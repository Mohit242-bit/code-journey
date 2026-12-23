// crash
import java.util.*;
public class CastWrong {
  public static void main(String[] args) {
    List<Object> row = new ArrayList<>();
    row.add("Ann");
    row.add("31"); // CAUSE
    row.add(true);
    String name = (String) row.get(0);
    int age = (Integer) row.get(1);
    System.out.println(name + " " + (age + 1));
  }
}
