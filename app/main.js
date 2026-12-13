// Paidi: a little cat that lives on your desktop.
//
// One transparent, click-through, always-on-top window covers the primary
// screen. The renderer draws the cat and asks us to stop ignoring the mouse
// only while the cursor is over the cat's pixels, so the rest of the screen
// keeps working as if the window were not there.
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const DEFAULTS = { scale: 0.7, chase: true, startup: false };
let settings = { ...DEFAULTS };
let settingsFile;
let win = null;
let tray = null;
let trayMenu = null;

function loadSettings() {
  settingsFile = path.join(app.getPath('userData'), 'settings.json');
  try {
    settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) };
  } catch {
    settings = { ...DEFAULTS };
  }
}

function saveSettings() {
  try {
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  } catch (err) {
    console.error('could not save settings', err);
  }
}

// The portable .exe unpacks itself to a temp folder on every run, so the
// startup entry must point at the original .exe the user double-clicked.
function exePath() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function applyStartup() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: settings.startup, path: exePath() });
}

function geometry() {
  const d = screen.getPrimaryDisplay();
  // 1px shorter than the screen: a topmost window exactly the size of the
  // screen makes Windows think a fullscreen app (a game or a presentation)
  // is running, which silences notifications.
  const bounds = { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height - 1 };
  // The floor is the top edge of the taskbar (the bottom of the work area).
  const floor = d.workArea.y + d.workArea.height - bounds.y;
  return { bounds, floor };
}

function sendGeometry() {
  if (!win) return;
  const g = geometry();
  win.setBounds(g.bounds);
  win.webContents.send('geometry', { width: g.bounds.width, height: g.bounds.height, floor: g.floor });
}

function createWindow() {
  const { bounds } = geometry();
  win = new BrowserWindow({
    ...bounds,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false, // never take keyboard focus away from your work
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => {
    win.showInactive();
    sendGeometry();
    win.webContents.send('settings', settings);
  });
  win.on('closed', () => {
    win = null;
  });
}

let lastCursor = null;
function pollCursor() {
  if (!win) return;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const c = { x: p.x - b.x, y: p.y - b.y };
  if (!lastCursor || lastCursor.x !== c.x || lastCursor.y !== c.y) {
    lastCursor = c;
    win.webContents.send('cursor', c);
  }
}

function command(name) {
  if (win) win.webContents.send('command', name);
}

function setSetting(key, value) {
  settings[key] = value;
  saveSettings();
  if (key === 'startup') applyStartup();
  if (win) win.webContents.send('settings', settings);
  buildTrayMenu();
}

function buildTrayMenu() {
  const size = (label, value) => ({
    label,
    type: 'radio',
    checked: Math.abs(settings.scale - value) < 0.01,
    click: () => setSetting('scale', value),
  });
  trayMenu = Menu.buildFromTemplate([
    { label: 'Paidi 🐾', enabled: false },
    { type: 'separator' },
    { label: 'Έλα εδώ', click: () => command('come') },
    { label: 'Τάισμα', click: () => command('feed') },
    { label: 'Ώρα για ύπνο', click: () => command('sleep') },
    { label: 'Ξύπνα', click: () => command('wake') },
    { label: 'Παιχνίδι', click: () => command('play') },
    { type: 'separator' },
    {
      label: 'Κυνηγάει το ποντίκι',
      type: 'checkbox',
      checked: settings.chase,
      click: (item) => setSetting('chase', item.checked),
    },
    {
      label: 'Μέγεθος',
      submenu: [size('Μικρό', 0.5), size('Μεσαίο', 0.7), size('Μεγάλο', 0.9), size('Πολύ μεγάλο', 1.2)],
    },
    {
      label: 'Ξεκινά με τα Windows',
      type: 'checkbox',
      checked: settings.startup,
      enabled: app.isPackaged,
      click: (item) => setSetting('startup', item.checked),
    },
    { type: 'separator' },
    { label: 'Έξοδος', click: () => app.quit() },
  ]);
  tray.setContextMenu(trayMenu);
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'tray.png'));
  tray = new Tray(icon);
  tray.setToolTip('Paidi');
  tray.on('click', () => command('come'));
  buildTrayMenu();
}

// right click on the cat: the tray menu at the cursor
ipcMain.on('menu', () => {
  if (win && trayMenu) trayMenu.popup({ window: win });
});

ipcMain.on('mouse-ignore', (_e, ignore) => {
  if (win) win.setIgnoreMouseEvents(ignore, { forward: true });
});

app.on('second-instance', () => command('come'));

app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('dev.koufos.paidi');
  loadSettings();
  applyStartup();
  createWindow();
  createTray();
  screen.on('display-metrics-changed', sendGeometry);
  screen.on('display-added', sendGeometry);
  screen.on('display-removed', sendGeometry);
  setInterval(pollCursor, 33);
  // Other topmost windows (the taskbar, for one) can end up above us; put the
  // cat back on top now and then. This does not take focus.
  setInterval(() => {
    if (win && !win.isDestroyed()) win.setAlwaysOnTop(true, 'screen-saver');
  }, 4000);
});

app.on('window-all-closed', () => app.quit());
