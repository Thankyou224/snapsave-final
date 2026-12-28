// Electron main process: opens a desktop window that loads the web app from our server,
// and answers IPC requests from the page (CSV export, notifications, action log).
const { app, BrowserWindow, ipcMain, dialog, Notification } = require('electron');
const fs = require('fs');
const path = require('path');

const SERVER_URL = 'http://127.0.0.1:3000';
const logFile = () => path.join(app.getPath('userData'), 'snapsave-log.txt');

function createWindow() {
  const win = new BrowserWindow({
    width: 1000,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), // gives the page window.electronAPI
      backgroundThrottling: false, // keep the 2-second refresh running when another window covers this one
    },
  });
  loadApp(win);
}

// Load the web app. If the server is not running yet, show a message and try again every 2 seconds.
function loadApp(win) {
  win.loadURL(SERVER_URL).catch(() => {
    win.loadURL('data:text/html,<h2 style="font-family:sans-serif">Waiting for the server at ' + SERVER_URL +
      '...<br>Run <code>npm start</code> in server_src/snapsave.</h2>');
    setTimeout(() => loadApp(win), 2000);
  });
}

// ---------- IPC handlers (one per channel name used in preload.js) ----------

// Ask where to save, then write the month's expenses as a CSV file. Returns the saved path (or null).
ipcMain.handle('file:exportCsv', async (event, month, expenses) => {
  const result = await dialog.showSaveDialog({
    defaultPath: `snapsave-${month}.csv`,
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  });
  if (result.canceled) return null;

  // Put every value in quotes (and double inner quotes) so commas in a name don't break the columns.
  const cell = (value) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const lines = ['id,date,store,category,items,total'];
  for (const e of expenses) {
    const items = e.items.map((item) => `${item.name} ${item.price}`).join('; '); // "Coffee 45; Sandwich 75"
    lines.push([e.id, e.date, e.store, e.category, items, e.total].map(cell).join(','));
  }
  fs.writeFileSync(result.filePath, '\uFEFF' + lines.join('\n')); // \uFEFF makes Excel read Chinese text correctly
  return result.filePath;
});

// Show a desktop notification (used for the 80% / 100% budget warnings).
ipcMain.handle('notify:budget', (event, title, body) => {
  new Notification({ title, body }).show();
});

// Append one line: "2026-12-04 10:30:00 | user=thanks | ADD_EXPENSE | id=3 | 85 NTD | Food"
ipcMain.handle('log:write', (event, parts) => {
  const time = new Date().toLocaleString('sv-SE'); // sv-SE locale gives "YYYY-MM-DD HH:MM:SS"
  fs.appendFileSync(logFile(), [time, ...parts].join(' | ') + '\n');
});

// Return the whole log file as text.
ipcMain.handle('log:read', () => {
  return fs.existsSync(logFile()) ? fs.readFileSync(logFile(), 'utf8') : '(log is empty)';
});

// ---------- App start / quit ----------
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
