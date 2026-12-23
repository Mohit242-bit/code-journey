// crash
import java.util.*;
public class ParseAge {
  public static void main(String[] args) {
    String file = "Ann;31\nBob; 25\nCid;47"; // CAUSE
    int sum = 0;
    for (String line : file.split("\n")) {
      String[] parts = line.split(";");
      sum += Integer.parseInt(parts[1]);
    }
    System.out.println(sum);
  }
}
