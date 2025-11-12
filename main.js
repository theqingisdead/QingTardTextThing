
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const fontkit = require('fontkit');

function createWindow () {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    show: false,
    backgroundColor: '#0b0c10'
  });
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});

function fontDirs() {
  const home = os.homedir();
  const dirs = [];
  if (process.platform === 'win32') {
    dirs.push(path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'));
    const localApp = process.env.LOCALAPPDATA;
    if (localApp) dirs.push(path.join(localApp, 'Microsoft', 'Windows', 'Fonts'));
  } else if (process.platform === 'darwin') {
    dirs.push('/System/Library/Fonts', '/Library/Fonts', path.join(home, 'Library', 'Fonts'));
  } else {
    dirs.push('/usr/share/fonts', '/usr/local/share/fonts', path.join(home, '.fonts'), path.join(home, '.local', 'share', 'fonts'));
  }
  return dirs;
}

function walk(dir, found=[]) {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, found);
      else if (/\.(ttf|otf)$/i.test(e.name)) found.push(p);
    }
  } catch (e) { /* ignore */ }
  return found;
}

ipcMain.handle('fonts:list', async () => {
  const dirs = fontDirs();
  const files = [];
  for (const d of dirs) walk(d, files);
  const list = [];
  for (const p of files) {
    try {
      const font = fontkit.openSync(p);
      const fullName = font.fullName || path.basename(p);
      list.push({ path: p, name: fullName });
    } catch (e) {
      // skip unreadable
    }
  }
  // dedupe by name+path
  const seen = new Set();
  const uniq = list.filter(f => {
    const key = f.name + '|' + f.path;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  uniq.sort((a,b) => a.name.localeCompare(b.name));
  return uniq;
});

ipcMain.handle('fonts:read', async (_evt, filePath) => {
  const data = fs.readFileSync(filePath);
  // return base64 to avoid structured clone / typed array edge cases
  return data.toString('base64');
});

ipcMain.handle('fonts:openDialog', async () => {
  const res = await dialog.showOpenDialog({
    title: 'Select a TTF/OTF font file',
    filters: [{ name: 'Fonts', extensions: ['ttf','otf'] }],
    properties: ['openFile']
  });
  if (res.canceled || !res.filePaths[0]) return null;
  return res.filePaths[0];
});
