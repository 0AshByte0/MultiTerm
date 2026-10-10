const { app, BrowserWindow, Menu, ipcMain, clipboard, shell, dialog, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

// Without an AppUserModelID Windows labels toasts "electron.app.…"; this one matches build.appId,
// which the installer also puts on the Start-menu shortcut (that's where Windows takes name + icon from).
const APP_ID = 'io.multiterm.app';
app.setName('MultiTerm');
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
const ICON = path.join(__dirname, '..', 'build', 'icon.png');

if (process.env.MULTITERM_USERDATA) app.setPath('userData', process.env.MULTITERM_USERDATA);

let pty;
try {
  pty = require('@lydell/node-pty');
} catch (err) {
  app.whenReady().then(() => dialog.showErrorBox('MultiTerm', 'node-pty konnte nicht geladen werden:\n' + (err.stack || err)));
}

// ---------- persistence (plain JSON in userData) ----------
const dataFile = (name) => path.join(app.getPath('userData'), name);
function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(dataFile(name), 'utf8')); } catch { return fallback; }
}
function writeJson(name, value) {
  try { fs.writeFileSync(dataFile(name), JSON.stringify(value, null, 2)); } catch (e) { console.error(e); }
}

const DEFAULT_SETTINGS = {
  defaultShell: 'powershell',
  fontFamily: "'Cascadia Mono', 'Cascadia Code', Consolas, monospace",
  fontSize: 14,
  lineHeight: 1.15,
  cursorStyle: 'bar',
  copyOnSelect: false,
  rightClick: 'smart', // 'smart' = copy if selection else paste, 'menu' = context menu
  restoreSession: true,
  notify: true,
  claudeShell: 'powershell',
  recentFolders: [],
  scrollback: 20000,
};

// ---------- shells ----------
function exists(p) { try { return fs.existsSync(p); } catch { return false; } }
function detectShells() {
  if (process.platform !== 'win32') {
    const sh = process.env.SHELL || '/bin/bash';
    return [{ id: 'default', name: path.basename(sh), file: sh, args: ['-l'] }];
  }
  const sys = process.env.SystemRoot || 'C:\\Windows';
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const list = [];
  const pwsh7 = path.join(pf, 'PowerShell', '7', 'pwsh.exe');
  if (exists(pwsh7)) list.push({ id: 'pwsh', name: 'PowerShell 7', file: pwsh7, args: ['-NoLogo'] });
  list.push({ id: 'powershell', name: 'PowerShell', file: path.join(sys, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), args: ['-NoLogo'] });
  list.push({ id: 'cmd', name: 'CMD', file: path.join(sys, 'System32', 'cmd.exe'), args: [] });
  const gitBash = [path.join(pf, 'Git', 'bin', 'bash.exe'), path.join(process.env['ProgramFiles(x86)'] || '', 'Git', 'bin', 'bash.exe')].find(exists);
  if (gitBash) list.push({ id: 'gitbash', name: 'Git Bash', file: gitBash, args: ['--login', '-i'] });
  const wsl = path.join(sys, 'System32', 'wsl.exe');
  if (exists(wsl)) list.push({ id: 'wsl', name: 'WSL', file: wsl, args: ['--cd', '~'] });
  return list;
}
const SHELLS = detectShells();

// ---------- window ----------
let win;
const ptys = new Map(); // id -> { proc, buf }

function createWindow() {
  const bounds = readJson('window.json', { width: 1280, height: 800 });
  win = new BrowserWindow({
    ...bounds,
    minWidth: 520,
    minHeight: 320,
    backgroundColor: '#0e1014',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#08090c', symbolColor: '#8b93a3', height: 38 },
    icon: ICON,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());

  // Dev aid: MULTITERM_SCREENSHOT=<file.png> captures the window after startup and quits.
  if (process.env.MULTITERM_SCREENSHOT) {
    win.webContents.on('console-message', (e) => console.log('[renderer]', e.message, e.sourceId + ':' + e.lineNumber));
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (process.env.MULTITERM_EVAL) {
        const r = await win.webContents.executeJavaScript(process.env.MULTITERM_EVAL).catch((e) => 'ERR ' + e);
        console.log('EVAL', JSON.stringify(r));
      }
      // MULTITERM_KEYS='[["Ctrl","V"],["Enter"]]' sends real (trusted) key presses
      for (const combo of JSON.parse(process.env.MULTITERM_KEYS || '[]')) {
        const keyCode = combo[combo.length - 1];
        const modifiers = combo.slice(0, -1).map((m) => m.toLowerCase());
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
        if (keyCode.length === 1 && !modifiers.length) win.webContents.sendInputEvent({ type: 'char', keyCode });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
        await new Promise((r) => setTimeout(r, 120));
      }
      if (process.env.MULTITERM_EVAL2) console.log('EVAL2', JSON.stringify(await win.webContents.executeJavaScript(process.env.MULTITERM_EVAL2).catch((e) => 'ERR ' + e)));
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.MULTITERM_SCREENSHOT, img.toPNG());
        app.quit();
      }, 1500);
    }, 2500));
  }

  // keep the window from navigating away when something is dropped/clicked
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('close', () => {
    if (!win.isMaximized() && !win.isMinimized()) writeJson('window.json', win.getBounds());
  });
  win.on('closed', () => {
    for (const { proc } of ptys.values()) { try { proc.kill(); } catch {} }
    ptys.clear();
    win = null;
  });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// ---------- pty ----------
// Output is batched per pty and flushed every few ms: far fewer IPC messages
// when a program floods the terminal (npm install, cat of a large file, ...).
let flushTimer = null;
function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    for (const [id, entry] of ptys) {
      if (entry.buf) { send('pty-data', { id, data: entry.buf }); entry.buf = ''; }
    }
  }, 4);
}

// Shell arguments that run `command` first and then keep the shell open,
// so a pane stays usable after e.g. `claude` exits.
function shellArgs(sh, command, hasCwd) {
  const base = sh.id === 'wsl' && hasCwd ? [] : sh.args;
  if (!command) return base;
  switch (sh.id) {
    case 'cmd': return ['/K', command];
    case 'gitbash': return ['--login', '-i', '-c', `${command}; exec bash --login -i`];
    case 'wsl': return [...base, '-e', 'bash', '-lic', `${command}; exec bash -l`];
    case 'default': return ['-lic', `${command}; exec ${sh.file} -l`];
    default: return [...base, '-NoExit', '-Command', command]; // PowerShell
  }
}

function childEnv() {
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'MultiTerm' };
  // If MultiTerm itself was started from a Claude Code session, don't let the
  // panes think they are nested inside it.
  for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_')) delete env[k];
  return env;
}

ipcMain.handle('pty-spawn', (e, { id, shellId, cols, rows, cwd, command }) => {
  if (!pty) return { ok: false, error: 'node-pty fehlt' };
  if (ptys.has(id)) return { ok: true };
  const sh = SHELLS.find((s) => s.id === shellId) || SHELLS[0];
  const hasCwd = !!(cwd && exists(cwd));
  const startDir = hasCwd ? cwd : os.homedir();
  try {
    const proc = pty.spawn(sh.file, shellArgs(sh, command, hasCwd), {
      name: 'xterm-256color',
      cols: Math.max(cols || 80, 2),
      rows: Math.max(rows || 24, 2),
      cwd: startDir,
      env: childEnv(),
    });
    const entry = { proc, buf: '' };
    ptys.set(id, entry);
    proc.onData((data) => { entry.buf += data; scheduleFlush(); });
    proc.onExit(({ exitCode }) => {
      if (entry.buf) { send('pty-data', { id, data: entry.buf }); entry.buf = ''; }
      ptys.delete(id);
      send('pty-exit', { id, exitCode });
    });
    return { ok: true, shell: { id: sh.id, name: sh.name }, cwd: startDir, home: os.homedir() };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.on('pty-input', (e, { id, data }) => { const p = ptys.get(id); if (p) p.proc.write(data); });
ipcMain.on('pty-resize', (e, { id, cols, rows }) => {
  const p = ptys.get(id);
  if (p && cols > 1 && rows > 1) { try { p.proc.resize(cols, rows); } catch {} }
});
ipcMain.on('pty-kill', (e, { id }) => {
  const p = ptys.get(id);
  if (p) { ptys.delete(id); try { p.proc.kill(); } catch {} }
});

// ---------- clipboard / misc ----------
ipcMain.handle('clip-read', () => clipboard.readText());
ipcMain.on('clip-write', (e, text) => clipboard.writeText(String(text ?? '')));
ipcMain.on('open-external', (e, url) => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); });

ipcMain.handle('context-menu', (e, { hasSelection }) => new Promise((resolve) => {
  let picked = null;
  const item = (label, id, accelerator, enabled = true) => ({ label, accelerator, enabled, click: () => { picked = id; } });
  const menu = Menu.buildFromTemplate([
    item('Kopieren', 'copy', 'Ctrl+Shift+C', hasSelection),
    item('Einfügen', 'paste', 'Ctrl+V'),
    item('Alles auswählen', 'selectAll', 'Ctrl+Shift+A'),
    { type: 'separator' },
    item('Rechts teilen', 'splitRight', 'Ctrl+Shift+D'),
    item('Unten teilen', 'splitDown', 'Ctrl+Shift+E'),
    { type: 'separator' },
    item('Leeren', 'clear', 'Ctrl+Shift+K'),
    item('Pane schließen', 'close', 'Ctrl+Shift+W'),
  ]);
  menu.popup({ window: win, callback: () => resolve(picked) });
}));

ipcMain.handle('init', () => ({
  shells: SHELLS.map(({ id, name }) => ({ id, name })),
  settings: { ...DEFAULT_SETTINGS, ...readJson('settings.json', {}) },
  session: readJson('session.json', null),
  platform: process.platform,
}));
ipcMain.on('save-settings', (e, s) => writeJson('settings.json', s));
ipcMain.on('save-session', (e, s) => { writeJson('session.json', s); e.returnValue = true; });
ipcMain.on('set-title', (e, t) => { if (win) win.setTitle(t); });
ipcMain.handle('pick-folder', async (e, start) => {
  const r = await dialog.showOpenDialog(win, { title: 'Projektordner für Claude wählen', defaultPath: start || os.homedir(), properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.on('flash', (e, on) => { if (win && !win.isDestroyed()) win.flashFrame(!!on); });
function focusWindow() { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }
ipcMain.on('focus-window', focusWindow);

const toasts = new Set(); // keep a reference, otherwise a GC'd Notification loses its click handler
ipcMain.on('notify', (e, { id, title, body }) => {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: ICON });
  toasts.add(n);
  const drop = () => toasts.delete(n);
  n.on('click', () => { drop(); focusWindow(); if (win && !win.isDestroyed()) win.webContents.send('notify-click', id); });
  n.on('close', drop);
  n.show();
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
