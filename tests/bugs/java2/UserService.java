// crash
import java.util.*;
public class UserService {
  interface Store { Optional<String> mail(int id); }
  static class MemoryStore implements Store {
    private final Map<Integer, String> mails = new HashMap<>();
    MemoryStore() {
      mails.put(1, "ann@shop.org");
      mails.put(2, null); // CAUSE
    }
    public Optional<String> mail(int id) { return Optional.of(mails.get(id)); }
  }
  private final Store store;
  UserService(Store store) { this.store = store; }
  String domain(int id) { return store.mail(id).map(m -> m.split("@")[1]).orElse("none"); }
  public static void main(String[] args) {
    UserService s = new UserService(new MemoryStore());
    System.out.println(s.domain(1));
    System.out.println(s.domain(2));
  }
}
