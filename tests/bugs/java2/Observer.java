// OUT "2"
import java.util.*;
public class Observer {
  interface Listener { void on(String what); }
  static class Bus {
    private List<Listener> all = new ArrayList<>();
    void add(Listener l) { all = new ArrayList<>(); all.add(l); } // CAUSE
    void send(String w) { for (Listener l : all) l.on(w); }
  }
  static int heard = 0;
  public static void main(String[] args) {
    Bus bus = new Bus();
    bus.add(w -> heard++);
    bus.add(w -> heard++);
    bus.send("hello");
    System.out.println(heard);
  }
}
