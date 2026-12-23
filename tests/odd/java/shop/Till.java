package shop;

import java.util.*;
import java.util.function.BiConsumer;
import shop.util.Money;

public class Till extends Base {
  private final Map<String, Integer> sold = new TreeMap<>();
  public Till(String name) { super(name); }
  public Till sell(String what, int n) { sold.merge(what, n, Integer::sum); add(PRICES.get(what) * n); return this; }
  public int total() { return Money.cents(sum); }
  public void each(BiConsumer<? super String, ? super Integer> f) { sold.forEach(f); }
  @Override public String toString() { return name + sold; }
  @Override public int hashCode() { return 11; }
}
abstract class Base { static final Map<String, Double> PRICES = Map.of("tea", 2.5, "cup", 4.0); protected double sum; protected final String name; Base(String name) { this.name = name; } void add(double x) { sum += x; Money.made++; } }
