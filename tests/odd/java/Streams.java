import java.util.*;
import java.util.function.*;
import java.util.stream.*;

class Streams {
  record Person(String name, int age, String town) { }
  static <A, B, C> Function<A, C> then(Function<? super A, ? extends B> f, Function<? super B, ? extends C> g) { return a -> g.apply(f.apply(a)); }
  static <T extends Comparable<? super T>> T most(Collection<? extends T> all) { T best = null; for (T t : all) if (best == null || t.compareTo(best) > 0) best = t; return best; }
  static boolean loud(String s) { System.out.print("[" + s + "]"); return s.length() > 2; }
  public static void main(String[] args) {
    List<Person> people = List.of(new Person("Ann", 31, "Rome"), new Person("Bob", 25, "Oslo"), new Person("Cid", 47, "Rome"), new Person("Dee", 25, "Bern"));
    Map<String, Double> ages = people.stream().collect(Collectors.groupingBy(Person::town, TreeMap::new, Collectors.averagingInt(Person::age))); System.out.println(ages);
    System.out.println(people.stream().sorted(Comparator.comparingInt(Person::age).thenComparing(Person::name, Comparator.reverseOrder())).map(p -> p.name().toUpperCase()).toList());
    System.out.println(IntStream.rangeClosed(1, 5).mapToObj(i -> "x".repeat(i)).filter(s -> s.length() % 2 == 1).collect(Collectors.joining("|")));
    System.out.println(Stream.iterate(1, x -> x * 3).limit(6).reduce(0, Integer::sum) + " " + Stream.of(1, 2, 3).mapToInt(Integer::intValue).summaryStatistics());
    System.out.println(Stream.of("a", "bbb", "cccc", "dd").filter(Streams::loud).findFirst().orElse("none"));
    System.out.println(Arrays.stream(new int[][] { { 1, 2 }, { 3 }, { } }).flatMapToInt(Arrays::stream).boxed().map(String::valueOf).collect(Collectors.toList()));
    Function<Integer, Integer> inc = x -> x + 1, dbl = x -> x * 2; System.out.println(inc.andThen(dbl).compose(inc).apply(5) + " " + then(inc, String::valueOf).apply(9).length());
    BiFunction<Integer, Integer, Integer> gcd = new BiFunction<>() { public Integer apply(Integer a, Integer b) { return b == 0 ? a : this.apply(b, a % b); } }; System.out.println(gcd.apply(84, 36));
    Supplier<List<String>> make = ArrayList::new; List<String> l = make.get(); l.add("made"); UnaryOperator<String> bang = s -> s + "!"; System.out.println(bang.apply(l.get(0)) + most(List.of(3, 9, 4)) + most(new HashSet<>(l)));
    IntFunction<int[]> arr = int[]::new; System.out.println(arr.apply(3).length); Predicate<String> empty = String::isEmpty; System.out.println(empty.negate().or(s -> s == null).test(""));
    System.out.println(people.stream().collect(Collectors.partitioningBy(p -> p.age() > 30, Collectors.mapping(Person::name, Collectors.toList()))));
    Optional<Person> old = people.stream().max(Comparator.comparing(Person::age)); System.out.println(old.map(Person::name).filter(n -> n.startsWith("C")).isPresent() + " " + old.get() + Optional.empty().isPresent() + Optional.ofNullable((String) null).map(String::length).orElseGet(() -> -1));
    double[] d = DoubleStream.of(1.5, 2.5).map(x -> x * x).toArray(); System.out.println(d[0] + d[1]); long n = LongStream.range(0, 3000).filter(x -> x % 7 == 3).count(); System.out.println(n);
    Runnable[] jobs = new Runnable[3]; int[] hits = new int[1]; for (int i = 0; i < jobs.length; i++) { final int k = i; jobs[i] = () -> hits[0] += k; } for (Runnable r : jobs) r.run(); System.out.println(hits[0]);
    System.out.println(Stream.of(5, 3, 1).sorted(Comparator.naturalOrder()).peek(x -> { if (x == 3) System.out.print("three "); }).anyMatch(x -> x > 3)); Map<Boolean, Long> m = Stream.of(1, 2, 3).collect(Collectors.partitioningBy(x -> x > 1, Collectors.counting())); System.out.println(m);
    System.out.println(IntStream.range(0, 40).parallel().map(x -> x * x).sum()); Iterator<Integer> gen = Stream.generate(new Supplier<Integer>() { int k = 0; public Integer get() { return k++; } }).iterator(); gen.next(); gen.next(); System.out.println(gen.next());
  }
}
