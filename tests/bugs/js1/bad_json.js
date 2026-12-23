// OUT "80"
function read(text) {
  return JSON.parse(text);
}
const settings = [
  '{"port": 80}',
  '{"port": 443,}', // CAUSE
];
const ports = settings.map(read);
console.log(ports[0].port);
