// crash
public class LinkedNull {
  static class Node { int value; Node next; Node(int v) { value = v; } }
  static Node head;
  static void add(int v) {
    Node n = new Node(v);
    if (head == null) { head = n; return; }
    Node at = head;
    while (at.next != null) at = at.next;
    at.next = n;
  }
  static int find(int v) {
    Node at = head;
    int place = 0;
    while (at.value != v) { // CAUSE
      at = at.next;
      place++;
    }
    return place;
  }
  public static void main(String[] args) {
    add(4); add(8); add(15);
    System.out.println(find(8));
    System.out.println(find(16));
  }
}
