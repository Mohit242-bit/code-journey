// OUT "[Ann, Cid, Bob]"
import java.util.*;
public class SortPeople {
  record Person(String name, int age) { }
  static class ByAge implements Comparator<Person> {
    public int compare(Person a, Person b) { return b.age() - a.age(); } // CAUSE
  }
  public static void main(String[] args) {
    List<Person> all = new ArrayList<>(List.of(new Person("Bob", 40), new Person("Ann", 20), new Person("Cid", 30)));
    all.sort(new ByAge());
    List<String> names = new ArrayList<>();
    for (Person p : all) names.add(p.name());
    System.out.println(names);
  }
}
