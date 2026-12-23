// OUT "1"
import java.util.*;
public class BookShelf {
  record Book(String title, int year) { }
  private final List<Book> books = new ArrayList<>();
  void add(Book b) { books.add(b); }
  long after(int year) { return books.stream().filter(b -> b.year() >= year).count(); } // CAUSE
  public static void main(String[] args) {
    BookShelf s = new BookShelf();
    s.add(new Book("Old", 1990));
    s.add(new Book("Middle", 2000));
    s.add(new Book("New", 2010));
    System.out.println(s.after(2000));
  }
}
