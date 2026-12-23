process.on('exit', code => console.log('bye', code));
console.log('before'); try { process.exit(0); } finally { console.log('not printed'); }
console.log('never');
