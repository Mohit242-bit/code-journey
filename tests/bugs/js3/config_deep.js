// crash
const config = { server: { port: 80 }, log: null }; // CAUSE
function level(cfg) {
  const { log } = cfg;
  return log.level || 'info';
}
console.log(config.server.port, level(config));
