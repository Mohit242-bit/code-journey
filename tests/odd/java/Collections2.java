import java.util.*;
import java.util.stream.*;

class Collections2 {
  record Card(String suit, int value) implements Comparable<Card> { public int compareTo(Card o) { return Integer.compare(value, o.value); } }
  static class Key { final int a; Key(int a) { this.a = a; } @Override public boolean equals(Object o) { return o instanceof Key && ((Key) o).a == a; } @Override public int hashCode() { return a % 3; } @Override public String toString() { return "K" + a; } }
  static class Range implements Iterable<Integer> {
    final int from, to;
    Range(int from, int to) { this.from = from; this.to = to; }
    public Iterator<Integer> iterator() { return new Iterator<>() { int at = from; public boolean hasNext() { return at < to; } public Integer next() { if (!hasNext()) throw new NoSuchElementException(); return at++; } }; }
  }
  public static void main(String[] args) {
    List<Integer> list = new ArrayList<>(List.of(5, 3, 8, 1));
    list.add(1, 9); list.remove(Integer.valueOf(8)); list.remove(0); list.set(0, list.get(0) + 1); list.addAll(List.of(4, 4)); list.sort(null);
    System.out.println(list + " " + list.indexOf(4) + " " + list.contains(10) + " " + list.subList(1, 3));
    ListIterator<Integer> it = list.listIterator();
    while (it.hasNext()) { int v = it.next(); if (v % 2 == 0) it.remove(); else it.set(v * 10); }
    System.out.println(list); list.removeIf(x -> x > 25); list.replaceAll(x -> x + 1); System.out.println(list);
    Map<String, List<Integer>> places = new TreeMap<>(Comparator.reverseOrder());
    String[] words = "a rose is a rose is a rose".split(" ");
    for (int i = 0; i < words.length; i++) places.computeIfAbsent(words[i], k -> new ArrayList<>()).add(i);
    System.out.println(places);
    Map<String, Integer> count = new HashMap<>();
    for (String w : words) { count.merge(w, 1, Integer::sum); count.put("all", count.getOrDefault("all", 0) + 1); }
    for (Map.Entry<String, Integer> e : new TreeMap<>(count).entrySet()) { e.getKey(); System.out.print(e.getKey() + "=" + e.getValue() + " "); }
    System.out.println(count.putIfAbsent("a", 100) + " " + count.computeIfPresent("a", (k, v) -> v > 2 ? null : v) + " " + count.containsKey("a"));
    Map<Key, String> keys = new HashMap<>(); for (int i = 0; i < 7; i++) keys.put(new Key(i % 5), "v" + i);
    System.out.println(keys.size() + keys.get(new Key(1)) + keys.remove(new Key(4)) + keys.get(new Key(4)));
    Deque<Integer> stack = new ArrayDeque<>(); stack.push(1); stack.push(2); stack.addLast(0); System.out.println(stack.pop() + stack.peekLast() + " " + stack);
    PriorityQueue<Card> heap = new PriorityQueue<>(Comparator.comparing(Card::value).thenComparing(Card::suit, Comparator.reverseOrder()));
    for (int v : new int[] { 4, 1, 3, 1 }) heap.add(new Card(v % 2 == 0 ? "hearts" : "spades" + heap.size(), v));
    StringBuilder order = new StringBuilder(); while (!heap.isEmpty()) order.append(heap.poll()).append(';'); System.out.println(order);
    int sum = 0; for (int x : new Range(2, 6)) for (int y : new Range(0, x)) sum += x * y; System.out.println(sum);
    int[][] tri = new int[5][]; for (int i = 0; i < tri.length; i++) { tri[i] = new int[i + 1]; tri[i][0] = tri[i][i] = 1; for (int j = 1; j < i; j++) tri[i][j] = tri[i - 1][j - 1] + tri[i - 1][j]; }
    System.out.println(Arrays.deepToString(tri)); int[] copy = tri[4].clone(); copy[2]++; System.arraycopy(copy, 1, copy, 0, 3); System.out.println(Arrays.toString(copy) + Arrays.toString(tri[4]) + Arrays.equals(copy, tri[4]));
    Integer[] boxed = { 3, 1, 2 }; Arrays.sort(boxed, Collections.reverseOrder()); System.out.println(Arrays.asList(boxed)); char[] cs = "hello".toCharArray(); Arrays.sort(cs); System.out.println(new String(cs) + cs.length);
    Set<String> seen = new LinkedHashSet<>(); for (String w : words) if (!seen.add(w)) seen.remove(w); System.out.println(seen);
    EnumMap<Thread.State, Integer> em = new EnumMap<>(Thread.State.class); em.put(Thread.State.NEW, 1); em.merge(Thread.State.NEW, 5, Integer::sum); System.out.println(em);
    BitSet bits = new BitSet(); bits.set(1); bits.set(5); System.out.println(bits + " " + bits.cardinality()); Collections.swap(list, 0, list.size() - 1); System.out.println(list + " " + Collections.max(count.values()));
    System.out.println(Stream.of(new Card("a", 3), new Card("b", 2)).sorted().map(Card::toString).collect(Collectors.joining(",", "<", ">")));
    LinkedList<Object> mixed = new LinkedList<>(Arrays.asList(1, 'c', 2.5, "s", null, 3L, new int[0].length)); mixed.removeFirst(); mixed.addFirst(true); System.out.println(mixed);
    Object[][] table = { { 1, "x" }, { null, new String[] { "deep" } } }; System.out.println(((String[]) table[1][1])[0] + table[0].length); var big = new ArrayList<Integer>(); for (int i = 0; i < 700; i++) big.add(i * i % 97); System.out.println(big.stream().mapToInt(x -> x).sum() + " " + big.get(699));
  }
}
