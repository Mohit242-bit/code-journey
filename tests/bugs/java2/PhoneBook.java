// crash
import java.util.*;
public class PhoneBook {
  static class Contact {
    final String name; final String phone;
    Contact(String name, String phone) { this.name = name; this.phone = phone; }
  }
  private final List<Contact> all = new ArrayList<>();
  void add(String name, String phone) { all.add(new Contact(name, phone)); }
  Contact find(String name) {
    for (Contact c : all) {
      if (c.name.equals(name)) return c;
    }
    return null;
  }
  public static void main(String[] args) {
    PhoneBook book = new PhoneBook();
    book.add("Ann", "123");
    book.add("bob", "456"); // CAUSE
    System.out.println(book.find("Ann").phone);
    System.out.println(book.find("Bob").phone);
  }
}
