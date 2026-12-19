const { Tray, Menu, nativeImage } = require('electron');

function createTray({ iconPath, onToggle, onRefresh, onSettings, onQuit }) {
  const tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }));
  tray.setToolTip('ווידג\'ט יומן');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'הצג / הסתר', click: onToggle },
    { label: 'רענן עכשיו', click: onRefresh },
    { label: 'הגדרות', click: onSettings },
    { type: 'separator' },
    { label: 'יציאה', click: onQuit },
  ]));
  tray.on('click', onToggle);
  return tray;
}

module.exports = { createTray };
