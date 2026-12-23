// OUT "true"
import java.util.*;
public class NoEquals {
  static class Point { // CAUSE
    final int x, y;
    Point(int x, int y) { this.x = x; this.y = y; }
  }
  public static void main(String[] args) {
    List<Point> path = new ArrayList<>();
    path.add(new Point(1, 2));
    path.add(new Point(3, 4));
    System.out.println(path.contains(new Point(3, 4)));
  }
}
