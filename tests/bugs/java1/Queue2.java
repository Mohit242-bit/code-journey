// OUT "first"
import java.util.*;
public class Queue2 {
  record Job(String name, int rank) { }
  public static void main(String[] args) {
    PriorityQueue<Job> q = new PriorityQueue<>((a, b) -> b.rank() - a.rank()); // CAUSE
    q.add(new Job("second", 2));
    q.add(new Job("first", 1));
    q.add(new Job("third", 3));
    System.out.println(q.poll().name());
  }
}
