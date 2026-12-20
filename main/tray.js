const { Tray, Menu, nativeImage } = require('electron');

function createTray({ iconPath, onToggle, onRefresh, onSettings, onQuit, onInstallUpdate }) {
  const tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }));
  tray.setToolTip('ווידג\'ט יומן');
  // updateVersion: a downloaded update waiting for a restart, shown as the first menu item.
  tray.setUpdateReady = (updateVersion) => tray.setContextMenu(Menu.buildFromTemplate([
    ...(updateVersion ? [{ label: `הפעל מחדש להתקנת עדכון (גרסה ${updateVersion})`, click: onInstallUpdate }, { type: 'separator' }] : []),
    { label: 'הצג / הסתר', click: onToggle },
    { label: 'רענן עכשיו', click: onRefresh },
    { label: 'הגדרות', click: onSettings },
    { type: 'separator' },
    { label: 'יציאה', click: onQuit },
  ]));
  tray.setUpdateReady(null);
  tray.on('click', onToggle);
  return tray;
}

module.exports = { createTray };
