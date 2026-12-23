// OUT "10"
import java.util.*;
public class ThreadSum {
  static int total = 0;
  public static void main(String[] args) throws Exception {
    List<Thread> all = new ArrayList<>();
    for (int i = 1; i <= 4; i++) {
      int n = i;
      Thread t = new Thread(() -> { synchronized (ThreadSum.class) { total += n; } });
      all.add(t);
      if (n < 4) t.start(); // CAUSE
    }
    for (Thread t : all) t.join();
    System.out.println(total);
  }
}
