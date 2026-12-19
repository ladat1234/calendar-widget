const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { normalizeSettings } = require('../lib/settingsSchema');

const emitter = new EventEmitter();
let current = null;
const file = () => path.join(app.getPath('userData'), 'settings.json');

function load() {
  try {
    current = normalizeSettings(JSON.parse(fs.readFileSync(file(), 'utf8')));
  } catch {
    current = normalizeSettings({});
  }
  return current;
}
const get = () => current || load();

function update(patch) {
  const prev = get();
  current = normalizeSettings({ ...prev, ...patch });
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(current, null, 2));
  emitter.emit('change', current, prev);
  return current;
}
const onChange = (cb) => emitter.on('change', cb);

module.exports = { load, get, update, onChange };
