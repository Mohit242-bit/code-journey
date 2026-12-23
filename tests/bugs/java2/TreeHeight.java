// OUT "3"
public class TreeHeight {
  static class Node { int v; Node l, r; Node(int v) { this.v = v; } }
  static Node add(Node n, int v) {
    if (n == null) return new Node(v);
    if (v < n.v) n.l = add(n.l, v); else n.r = add(n.r, v);
    return n;
  }
  static int height(Node n) {
    if (n == null) return 0;
    return Math.max(height(n.l), height(n.r)); // CAUSE
  }
  public static void main(String[] args) {
    Node root = null;
    for (int v : new int[] { 5, 3, 8, 9 }) root = add(root, v);
    System.out.println(height(root));
  }
}
