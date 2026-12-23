// OUT "Rex says woof"
public class Inherit {
  static class Animal {
    String name;
    Animal(String n) { name = n; }
    String sound() { return "..."; }
    String talk() { return name + " says " + sound(); }
  }
  static class Dog extends Animal {
    Dog(String n) { super(n); }
    String Sound() { return "woof"; } // CAUSE
  }
  public static void main(String[] args) {
    Animal a = new Dog("Rex");
    System.out.println(a.talk());
  }
}
