class DeepRecursion {
  static int down(int n) { if (n == 0) return 0; return down(n - 1) + 1; }
  static long ways(int a, int b) { return a == 0 || b == 0 ? 1 : ways(a - 1, b) + ways(a, b - 1); }
  public static void main(String[] a) { System.out.println(down(3000)); System.out.println(ways(8, 8)); long s = 0; for (int i = 0; i < 60000; i++) { s += i % 3; s ^= i; } System.out.println(s); }
}
