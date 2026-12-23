// OUT "1"
class Team {
  static members = []; // CAUSE
  add(name) {
    Team.members.push(name);
    return Team.members.length;
  }
}
const red = new Team();
const blue = new Team();
red.add('Tom');
console.log(blue.add('Ann'));
