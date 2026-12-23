// crash
public class LinkedStack {
  static class Node { int value; Node next; Node(int v, Node n) { value = v; next = n; } }
  private Node top;
  void push(int v) { top = new Node(v, top); }
  int pop() {
    int v = top.value;
    top = top.next;
    return v;
  }
  public static void main(String[] args) {
    LinkedStack s = new LinkedStack();
    s.push(1);
    s.push(2);
    int sum = 0;
    for (int i = 0; i < 3; i++) sum += s.pop(); // CAUSE
    System.out.println(sum);
  }
}
