class EndsEarly {
  static int depth = 0;
  static void work(int n) { try { if (n == 3) { System.out.println("leaving"); System.exit(0); } work(n + 1); } finally { System.out.println("never printed"); } }
  public static void main(String[] a) { Runtime.getRuntime().addShutdownHook(new Thread(() -> System.out.println("hook " + depth))); depth = 2; work(0); }
}
