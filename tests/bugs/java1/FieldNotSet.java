// crash
public class FieldNotSet {
  static class User {
    private String name;
    private String town;
    User(String name, String town) {
      this.name = name;
      town = town; // CAUSE
    }
    String label() { return name + " from " + town.toUpperCase(); }
  }
  public static void main(String[] args) {
    User u = new User("Ann", "Rome");
    System.out.println(u.label());
  }
}
