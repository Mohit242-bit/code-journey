import java.util.*;

/** Ann is in the book, but somebody wrote "ann" with a small letter. */
public class Phones {
  record Contact(String name, String phone) { }

  private final List<Contact> all = new ArrayList<>();

  void add(String name, String phone) { all.add(new Contact(name, phone)); }

  Contact find(String name) {
    for (Contact c : all) {
      if (c.name().equals(name)) return c;
    }
    return null;
  }

  public static void main(String[] args) {
    Phones book = new Phones();
    book.add("Bob", "456");
    book.add("ann", "123");
    for (String name : List.of("Bob", "Ann")) {
      System.out.println(name + ": " + book.find(name).phone());
    }
  }
}
