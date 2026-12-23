// crash
import java.util.*;
import java.util.stream.*;
public class StreamMax {
  record Item(String name, int price) { }
  static List<Item> cheap(List<Item> all, int limit) {
    return all.stream().filter(i -> i.price() > limit).collect(Collectors.toList()); // CAUSE
  }
  public static void main(String[] args) {
    List<Item> items = List.of(new Item("tea", 3), new Item("cup", 8));
    Item best = cheap(items, 10).stream().max(Comparator.comparingInt(Item::price)).get();
    System.out.println(best.name());
  }
}
