const test = require('node:test');
const assert = require('node:assert/strict');
const { desktopStillShown } = require('../lib/desktopShown');

const win = (cls, extra = {}) => ({ cls, visible: true, cloaked: false, topmost: false, empty: false, ...extra });

test('desktop right under the widget means Show desktop is on', () => {
  assert.equal(desktopStillShown([win('Progman'), win('Chrome_WidgetWin_1')]), true);
});

test('an app window under the widget means windows are back', () => {
  assert.equal(desktopStillShown([win('Chrome_WidgetWin_1'), win('Progman')]), false);
});

test('topmost flyouts such as the tray overflow do not end Show desktop', () => {
  assert.equal(desktopStillShown([
    win('Shell_TrayWnd', { topmost: true }),
    win('TopLevelWindowForOverflowXamlIsland', { topmost: true }),
    win('Progman'),
  ]), true);
});

test('hidden, cloaked and empty windows are skipped', () => {
  assert.equal(desktopStillShown([
    win('ApplicationFrameWindow', { cloaked: true }),
    win('Hidden', { visible: false }),
    win('Zero', { empty: true }),
    win('Progman'),
    win('Notepad'),
  ]), true);
});

test('no ordinary window below means not shown', () => {
  assert.equal(desktopStillShown([win('Shell_TrayWnd', { topmost: true })]), false);
});
