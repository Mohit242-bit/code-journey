// crash
public class NullArray {
  static class Player { String name; int points; Player(String n) { name = n; } }
  public static void main(String[] args) {
    Player[] team = new Player[3];
    team[0] = new Player("Ann");
    team[2] = new Player("Cid"); // CAUSE
    int sum = 0;
    for (int i = 0; i < team.length; i++) {
      team[i].points += i;
      sum += team[i].points;
    }
    System.out.println(sum);
  }
}
