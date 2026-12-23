// OUT "70"
public class BankBalance {
  static class Account {
    private int balance;
    Account(int start) { balance = start; }
    void deposit(int amount) { balance += amount; }
    boolean withdraw(int amount) {
      if (amount < balance) balance += amount; // CAUSE
      else return false;
      return true;
    }
    int getBalance() { return balance; }
  }
  public static void main(String[] args) {
    Account a = new Account(50);
    a.deposit(40);
    a.withdraw(20);
    System.out.println(a.getBalance());
  }
}
