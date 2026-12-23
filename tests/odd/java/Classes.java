import java.util.*;
import java.util.function.*;

/** Inheritance, interfaces with bodies, abstract classes, inner classes, the order in which things get their first values */
public class Classes {
  static final List<String> ORDER = new ArrayList<>();
  static int made;
  static { ORDER.add("static block"); }
  int number = next("field");
  { ORDER.add("block of the object"); }
  Classes() { this("nobody"); ORDER.add("constructor without anything"); }
  Classes(String name) { super(); ORDER.add("constructor " + name); }
  static int next(String why) { ORDER.add(why); return ++made; }

  interface Shape { double area(); default String text() { return name() + " " + String.format(Locale.ROOT, "%.2f", area()); } String name(); static Shape unit() { return new Square(1); } }
  static abstract class Base implements Shape {
    protected final String name; private static int count = 0;
    Base(String name) { this.name = name; count++; setup(); }
    void setup() { }
    public String name() { return name; }
    static int count() { return count; }
    @Override public String toString() { return getClass().getSimpleName() + ":" + text(); }
  }
  static class Circle extends Base { final double r; Circle(double r) { super("circle"); this.r = r; } public double area() { return Math.PI * r * r; } }
  static class Square extends Base {
    double side; String seen = "first";
    Square(double side) { super("square"); this.side = side; }
    @Override void setup() { seen = "from setup"; }               // runs before the fields get their values
    public double area() { return side * side; }
  }
  static class Cube extends Square { Cube(double s) { super(s < 0 ? -s : s); } @Override public double area() { return 6 * super.area(); } @Override public String name() { return "cube of " + super.name(); } }

  class Counter {                                               // needs an object of Classes
    int n = number;
    Counter up() { n++; number += 10; Classes.this.number++; return this; }
    class Deep { int all() { return n + number + made; } }
  }
  static class Shadow { int x = 1; void set(int x) { this.x = x; { int y = x; x = y + 1; } this.x += x; } }
  static class Parent { String who = "parent"; String hello() { return "hello " + who; } }
  static class Child extends Parent { String who = "child"; String both() { return who + super.who + ((Parent) this).who + hello(); } }

  public static void main(String[] args) {
    Classes c = new Classes();
    System.out.println(ORDER + " " + c.number);
    List<Shape> shapes = List.of(new Circle(1), new Square(2), new Cube(-3), Shape.unit());
    for (Shape s : shapes) System.out.println(s);
    System.out.println(Base.count() + " " + ((Square) shapes.get(1)).seen);
    Classes.Counter counter = c.new Counter();
    counter.up().up().up();
    Counter.Deep deep = counter.new Deep();
    System.out.println(counter.n + " " + c.number + " " + deep.all());
    Shadow s = new Shadow(); s.set(4); System.out.println(s.x);
    Child child = new Child(); System.out.println(child.both() + ((Parent) child).who);
    int base = 7;
    abstract class Local { int k = base; abstract int f(int x); int twice(int x) { return f(f(x)) + k; } }
    Local plus = new Local() { int calls; int f(int x) { calls++; return x + base + calls; } };
    System.out.println(plus.twice(1));
    Supplier<Supplier<Integer>> two = () -> { int[] n = { 0 }; return () -> ++n[0] + base; };
    Supplier<Integer> one = two.get(); one.get(); System.out.println(one.get() + two.get().get());
    Object o = new Object() { int hidden = 3; @Override public String toString() { return "hidden " + hidden++ + hidden; } };
    System.out.println(o);
    var anon = new Object() { int a = 1; int b() { return a + 1; } };
    anon.a = 5; System.out.println(anon.a + anon.b());
  }
}
