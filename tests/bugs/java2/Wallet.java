// OUT "15"
public class Wallet {
  private int money;
  Wallet(int start) { int money = start; } // CAUSE
  void add(int n) { money += n; }
  public static void main(String[] args) {
    Wallet w = new Wallet(10);
    w.add(5);
    System.out.println(w.money);
  }
}
