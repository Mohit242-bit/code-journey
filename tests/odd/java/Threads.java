import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

class Threads {
  static class Account { private int money; synchronized void add(int n) { int old = money; money = old + n; } int money() { synchronized (this) { return money; } } }
  static class Box<T> { private final Queue<T> q = new LinkedList<>(); synchronized void put(T t) throws InterruptedException { while (q.size() >= 2) wait(); q.add(t); notifyAll(); } synchronized T take() throws InterruptedException { while (q.isEmpty()) wait(); T t = q.remove(); notifyAll(); return t; } }
  static volatile boolean ready; static final ThreadLocal<Integer> OWN = ThreadLocal.withInitial(() -> 7);
  static class Sum extends RecursiveTask<Long> { final int from, to; Sum(int a, int b) { from = a; to = b; } protected Long compute() { if (to - from < 50) { long s = 0; for (int i = from; i < to; i++) s += i; return s; } int m = (from + to) / 2; Sum l = new Sum(from, m), r = new Sum(m, to); l.fork(); return r.compute() + l.join(); } }
  public static void main(String[] args) throws Exception {
    Account a = new Account(); Thread[] ts = new Thread[4]; for (int i = 0; i < ts.length; i++) { int k = i; ts[i] = new Thread(() -> { for (int j = 0; j < 50; j++) a.add(k); }, "worker-" + i); ts[i].start(); } for (Thread t : ts) t.join(); System.out.println(a.money());
    Box<Integer> box = new Box<>(); int[] sum = { 0 }; Thread eat = new Thread(() -> { try { for (int i = 0; i < 20; i++) sum[0] += box.take(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }); eat.start(); for (int i = 0; i < 20; i++) box.put(i); eat.join(); System.out.println(sum[0]);
    ExecutorService pool = Executors.newFixedThreadPool(3); List<Future<String>> fs = new ArrayList<>(); for (int i = 0; i < 6; i++) { int n = i; fs.add(pool.submit(() -> { if (n == 4) throw new IllegalArgumentException("four"); return "job" + n; })); }
    for (Future<String> f : fs) try { System.out.print(f.get() + " "); } catch (ExecutionException e) { System.out.print(e.getCause().getMessage() + " "); } System.out.println(); pool.shutdown(); System.out.println(pool.awaitTermination(5, TimeUnit.SECONDS));
    CompletableFuture<Integer> cf = CompletableFuture.supplyAsync(() -> 20).thenApply(x -> x + 1).thenCombine(CompletableFuture.supplyAsync(() -> 2), (x, y) -> x * y); System.out.println(cf.get()); System.out.println(CompletableFuture.supplyAsync(() -> { if (true) throw new RuntimeException("later"); return 1; }).exceptionally(e -> -1).join());
    AtomicInteger n = new AtomicInteger(); ConcurrentHashMap<String, Integer> m = new ConcurrentHashMap<>(); CountDownLatch latch = new CountDownLatch(3); for (int i = 0; i < 3; i++) new Thread(() -> { for (int j = 0; j < 30; j++) { n.incrementAndGet(); m.merge("k" + j % 3, 1, Integer::sum); } latch.countDown(); }).start(); latch.await(); System.out.println(n + " " + new TreeMap<>(m));
    Thread d = new Thread(() -> { while (true) try { Thread.sleep(1000); } catch (InterruptedException e) { return; } }); d.setDaemon(true); d.start(); Thread w = new Thread(() -> { while (!ready) Thread.onSpinWait(); System.out.println("ready " + OWN.get()); }); OWN.set(1); w.start(); ready = true; w.join(); System.out.println(OWN.get());
    ReentrantLock lock = new ReentrantLock(); lock.lock(); try { System.out.println(lock.isHeldByCurrentThread()); } finally { lock.unlock(); } System.out.println(new ForkJoinPool(2).invoke(new Sum(0, 1000))); ScheduledExecutorService s = Executors.newSingleThreadScheduledExecutor(); System.out.println(s.schedule(() -> "scheduled", 10, TimeUnit.MILLISECONDS).get()); s.shutdownNow();
    try (var v = Executors.newVirtualThreadPerTaskExecutor()) { Future<Integer> f = v.submit(() -> 5); System.out.println(f.get()); } Thread vt = Thread.ofVirtual().start(() -> System.out.println("virtual")); vt.join(); Timer timer = new Timer(true); CountDownLatch once = new CountDownLatch(1); timer.schedule(new TimerTask() { public void run() { System.out.println("tick"); once.countDown(); } }, 5); once.await(); System.out.println(Thread.currentThread().getName());
  }
}
