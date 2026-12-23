// OUT "locked"
public class LoginState {
  enum State { OPEN, WARNED, LOCKED }
  static State next(State s, boolean ok) {
    if (ok) return State.OPEN;
    switch (s) {
      case OPEN: return State.WARNED;
      case WARNED: return State.OPEN; // CAUSE
      default: return State.LOCKED;
    }
  }
  public static void main(String[] args) {
    State s = State.OPEN;
    for (int i = 0; i < 3; i++) s = next(s, false);
    System.out.println(s.name().toLowerCase());
  }
}
