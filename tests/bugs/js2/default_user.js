// OUT "guest"
function nameOf(user) {
  if (user.name) return user.name;
  return 'guest';
}
function greet(session) {
  return nameOf(session.user);
}
const sessions = [{ id: 1, user: { name: 'Tom' } }, { id: 2, user: null }]; // CAUSE
console.log(greet(sessions[1]));
