class Lost extends Error { constructor(what, options) { super('lost: ' + what, options); this.name = 'Lost'; this.what = what; } }
function f(n) { try { if (n === 0) throw new Lost('key'); if (n === 1) return 'one'; if (n === 2) null.x; if (n === 3) undefinedName; if (n === 4) (void 0)(); return 'none'; } catch (e) { if (e instanceof Lost) return e.what; return `${e.name}: ${e.message}`; } finally { if (n === 5) return 'final'; } }
for (let i = 0; i < 6; i++) console.log(i, f(i));
try { try { throw new Error('inner'); } catch (cause) { throw new Lost('outer', { cause }); } } catch ({ message, cause }) { console.log(message, cause.message); }
try { JSON.parse('{bad'); } catch (e) { console.log(e instanceof SyntaxError); } try { [].reduce((a, b) => a); } catch (e) { console.log(e.message); }
try { throw 'text'; } catch (e) { console.log(e); } try { throw { code: 5 }; } catch { console.log('no name'); }
const deep = n => { if (n === 0) throw new RangeError('deep'); return deep(n - 1); }; try { deep(50); } catch (e) { console.log(e.stack.split('\n').length, e.stack.split('\n')[0], /errors\.js:\d+:\d+/.test(e.stack)); }
const forever = () => forever(); try { forever(); } catch (e) { console.log(e.name); }
label: try { break label; } finally { console.log('left'); } for (const x of [1, 2]) { try { continue; } finally { console.log('next', x); } }
const e = new Error('kept'); console.log(e.message, Object.keys(e), String(e)); const { stack } = new Error('where'); console.log(stack.split('\n')[1].replace(/.*[/(]/, ''));
process.on('uncaughtException', x => { console.log('last chance', x.message); }); setTimeout(() => { throw new Error('in a timer'); }, 1); setTimeout(() => console.log('still alive'), 5);
