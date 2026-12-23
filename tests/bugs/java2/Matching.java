// crash
import java.util.*;
public class Matching {
  sealed interface Shape permits Circle, Box { }
  record Circle(double r) implements Shape { }
  record Box(double w, Double h) implements Shape { }
  static double area(Shape s) {
    return switch (s) {
      case Circle c -> 3 * c.r() * c.r();
      case Box b -> b.w() * b.h();
    };
  }
  public static void main(String[] args) {
    List<Shape> all = List.of(new Circle(1), new Box(2, null)); // CAUSE
    double sum = 0;
    for (Shape s : all) sum += area(s);
    System.out.println(sum);
  }
}
