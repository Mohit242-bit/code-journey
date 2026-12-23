// OUT "Item tea"
public class ToStringMissing {
  static class Item { // CAUSE
    String name;
    Item(String n) { name = n; }
    public String tostring() { return "Item " + name; }
  }
  public static void main(String[] args) {
    Item i = new Item("tea");
    System.out.println(i);
  }
}
