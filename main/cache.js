const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const file = () => path.join(app.getPath('userData'), 'cache.json');

function read() {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; }
}
function write(data) {
  try { fs.writeFileSync(file(), JSON.stringify(data)); } catch (e) { console.error('cache write failed:', e.message); }
}
function clear() {
  try { fs.unlinkSync(file()); } catch { /* nothing cached */ }
}

module.exports = { read, write, clear };
