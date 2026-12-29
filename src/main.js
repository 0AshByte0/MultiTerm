const { app, BrowserWindow, Menu, ipcMain, clipboard, shell, dialog, Notification, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { execFile } = require('child_process');
const I18N = require('./i18n.js');
const TEAM = require('./team.js');

// Without an AppUserModelID Windows labels toasts "electron.app.…"; this one matches build.appId,
// which the installer also puts on the Start-menu shortcut (that's where Windows takes name + icon from).
const MAC = process.platform === 'darwin';
const APP_ID = 'io.multiterm.app';
app.setName('MultiTerm');
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
const ICON = path.join(__dirname, '..', 'build', 'icon.png');

if (process.env.MULTITERM_USERDATA) app.setPath('userData', process.env.MULTITERM_USERDATA);
// A second window may run, but only the first one owns session.json, otherwise they overwrite each other.
const ownsSession = app.requestSingleInstanceLock();

let pty;
try {
  pty = require('@lydell/node-pty');
} catch (err) {
  app.whenReady().then(() => dialog.showErrorBox('MultiTerm', `${t('ptyFailed')}\n${err.stack || err}`));
}

// ---------- persistence (plain JSON in userData) ----------
const dataFile = (name) => path.join(app.getPath('userData'), name);
function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(dataFile(name), 'utf8')); } catch { return fallback; }
}
function writeJson(name, value) {
  // via a temp file, so a crash mid-write can't leave a truncated file behind
  const file = dataFile(name), tmp = `${file}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(value, null, 2)); fs.renameSync(tmp, file); } catch (e) { console.error(e); }
}

const DEFAULT_SETTINGS = {
  language: 'auto', // follows Windows; or a language id from i18n.js
  defaultShell: 'powershell',
  fontFamily: MAC ? 'Menlo, Monaco, monospace' : "'Cascadia Mono', 'Cascadia Code', Consolas, monospace",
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
  theme: 'nacht',
  sidebar: true,
  confirmClose: true,
  ollamaModel: 'kimi-k2.7-code:cloud',
  agentNotes: true, // type a short note into the parent pane when a child pane is done
};

const systemLang = () => app.getPreferredSystemLanguages()[0] || app.getLocale();
const currentLang = () => I18N.resolve(readJson('settings.json', {}).language, systemLang());
const t = (key, vars) => I18N.translate(currentLang(), key, vars);

// ---------- shells ----------
function exists(p) { try { return fs.existsSync(p); } catch { return false; } }
// Claude Code itself runs without Node.js, but its hooks and `mt` are small Node scripts
const onPath = (name) => (process.env.PATH || process.env.Path || '').split(path.delimiter)
  .some((dir) => dir && (process.platform === 'win32' ? ['.exe', '.cmd'] : ['']).some((ext) => exists(path.join(dir, name + ext))));
const hasNode = () => onPath('node');
function detectShells() {
  if (process.platform !== 'win32') {
    // the user's own shell first: it is the default
    const files = [process.env.SHELL, '/bin/zsh', '/bin/bash', '/opt/homebrew/bin/fish'].filter((f) => f && exists(f));
    const names = new Set();
    return files.map((file) => ({ id: path.basename(file), name: path.basename(file), file, args: ['-l'] }))
      .filter((s) => !names.has(s.id) && names.add(s.id));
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

// Apps started from Finder or the Dock get a bare PATH without Homebrew, nvm & co. Ask the login shell for the real one.
function loadLoginPath() {
  if (!MAC) return Promise.resolve();
  return new Promise((resolve) => {
    const child = execFile(SHELLS[0].file, ['-lic', 'printf "__MT__%s__MT__" "$PATH"'], { timeout: 5000 }, (err, stdout) => {
      const m = /__MT__(.+?)__MT__/s.exec(stdout || '');
      // fish prints its PATH list with spaces
      if (m) process.env.PATH = SHELLS[0].id === 'fish' ? m[1].split(' ').join(':') : m[1];
      resolve();
    });
    child.stdin?.end();
  });
}

// ---------- window ----------
let win;
let lastCrash = 0;
const ptys = new Map(); // id -> { proc, buf }

function createWindow() {
  const bounds = readJson('window.json', { width: 1280, height: 800 });
  const quiet = !!process.env.MULTITERM_SCREENSHOT;
  const testRun = quiet && !app.isPackaged; // never in an installed copy: it runs code from env
  if (quiet) Object.assign(bounds, { x: 1920, y: 40 }); // second screen, never steals focus
  win = new BrowserWindow({
    ...bounds,
    minWidth: 520,
    minHeight: 320,
    backgroundColor: '#0e1014',
    titleBarStyle: 'hidden',
    ...(MAC ? { trafficLightPosition: { x: 13, y: 12 } } : { titleBarOverlay: { color: '#08090c', symbolColor: '#8b93a3', height: 38 } }),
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
  // macOS needs its menu for Cmd+Q, Cmd+H and copy/paste in text fields; terminals handle their keys first
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  win.on('enter-full-screen', () => send('fullscreen', true)); // the traffic lights disappear
  win.on('leave-full-screen', () => send('fullscreen', false));
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => (quiet ? win.showInactive() : win.show()));

  // Dev aid: MULTITERM_SCREENSHOT=<file.png> captures the window after startup and quits.
  if (testRun) {
    win.webContents.on('will-prevent-unload', (e) => e.preventDefault()); // a test must always be able to quit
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
      if (process.env.MULTITERM_EVAL3) console.log('EVAL3', JSON.stringify(await win.webContents.executeJavaScript(process.env.MULTITERM_EVAL3).catch((e) => 'ERR ' + e)));
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.MULTITERM_SCREENSHOT, img.toPNG());
        app.quit();
      }, 1500);
    }, 2500));
  }

  // A crashed renderer would leave a dead window: start over, which also restores the saved tabs.
  win.webContents.on('render-process-gone', (e, { reason }) => {
    if (reason === 'clean-exit' || !win || win.isDestroyed()) return;
    killPtys();
    // the reloaded page knows nothing of calls the old one was handling: answer them instead of letting mt hang
    for (const reply of mtPending.values()) reply(503, { ok: false, error: t('mtNoWindow') });
    mtPending.clear();
    const again = Date.now() - lastCrash < 30000; // crashing right after the restart: don't loop
    lastCrash = Date.now();
    if (again) { dialog.showErrorBox('MultiTerm', t('rendererCrashed', { reason })); win.destroy(); return; }
    win.webContents.once('did-finish-load', () => send('toast', t('rendererCrashed', { reason })));
    win.webContents.reload();
  });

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
    killPtys();
    win = null;
  });
}

function killPtys() {
  for (const { proc } of ptys.values()) { try { proc.kill(); } catch {} }
  ptys.clear();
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

// Each shell reports its current folder with OSC 9;9 at every prompt (the sequence Windows Terminal
// uses), so restored panes and splits open where you actually were. cmd and bash get it through env.
const PS_REPORT_CWD = "$global:__mtPrompt=$function:prompt;function global:prompt{[Console]::Write([char]27+']9;9;'+$PWD.ProviderPath+[char]7);& $global:__mtPrompt}";

// Shell arguments that run `command` first and then keep the shell open,
// so a pane stays usable after e.g. `claude` exits.
function shellArgs(sh, command, hasCwd) {
  const base = sh.id === 'wsl' && hasCwd ? [] : sh.args;
  if (sh.id === 'powershell' || sh.id === 'pwsh') {
    return [...base, '-NoExit', '-Command', command ? `${PS_REPORT_CWD};${command}` : PS_REPORT_CWD];
  }
  if (!command) return base;
  switch (sh.id) {
    case 'cmd': return ['/K', command];
    case 'gitbash': return ['--login', '-i', '-c', `${command}; exec bash --login -i`];
    case 'wsl': return [...base, '-e', 'bash', '-lic', `${command}; exec bash -l`];
    case 'fish': return ['-lic', `set -x PATH "$MULTITERM_BIN" $PATH; ${command}; exec "${sh.file}" -l`];
    // the startup files may have rebuilt PATH, and no prompt has run yet that would put mt back
    default: return ['-lic', `export PATH="$MULTITERM_BIN:$PATH"; ${command}; ZDOTDIR="$MULTITERM_ZSH" exec "${sh.file}" -l`];
  }
}

// zsh reads its startup files from ZDOTDIR: src/zsh/.zshenv hooks in there and then hands over to the user's files
const zshDir = () => path.join(app.getPath('userData'), 'zsh');

function childEnv(paneId) {
  const env = {
    ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'MultiTerm',
    MULTITERM_PANE_ID: String(paneId),
    MULTITERM_LANG: currentLang(),
  };
  if (process.platform === 'win32') {
    env.PROMPT = `$e]9;9;$P$e\\${process.env.PROMPT || '$P$G'}`; // cmd
    env.PROMPT_COMMAND = 'printf "\\033]9;9;%s\\a" "$(pwd -W)"'; // Git Bash
  } else {
    env.PROMPT_COMMAND = 'printf "\\033]9;9;%s\\a" "$PWD"'; // bash
    Object.assign(env, { MULTITERM_BIN: mtBinDir(), MULTITERM_ZSH: zshDir(), ZDOTDIR: zshDir() });
    if (process.env.ZDOTDIR) env.MULTITERM_USER_ZDOTDIR = process.env.ZDOTDIR;
    // also missing when started from Finder; without it umlauts break
    if (!env.LANG && !env.LC_ALL && !env.LC_CTYPE) env.LANG = 'en_US.UTF-8';
  }
  if (hookPort) Object.assign(env, { MULTITERM_HOOK_PORT: String(hookPort), MULTITERM_HOOK_TOKEN: paneToken(paneId) });
  // `mt` (see mt.cjs) comes first on PATH; Windows calls the variable "Path", so keep its spelling
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  env[pathKey] = `${mtBinDir()}${path.delimiter}${env[pathKey] || ''}`;
  // If MultiTerm itself was started from a Claude Code session, don't let the
  // panes think they are nested inside it.
  for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k === 'CODEX_THREAD_ID' || k.startsWith('CLAUDE_CODE_')) delete env[k];
  return env;
}

ipcMain.handle('pty-spawn', (e, { id, shellId, cols, rows, cwd, command }) => {
  if (!pty) return { ok: false, error: t('ptyMissing') };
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
      env: childEnv(id),
    });
    const entry = { proc, buf: '' };
    ptys.set(id, entry);
    proc.onData((data) => { entry.buf += data; scheduleFlush(); });
    proc.onExit(({ exitCode }) => {
      if (ptys.get(id) !== entry) return; // closed on purpose; after a reload the id may belong to a new pane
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
ipcMain.handle('clip-has-image', () => !clipboard.readImage().isEmpty());
ipcMain.on('clip-write', (e, text) => clipboard.writeText(String(text ?? '')));
ipcMain.on('open-external', (e, url) => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); });

ipcMain.handle('context-menu', (e, { hasSelection }) => new Promise((resolve) => {
  let picked = null;
  const item = (label, id, accelerator, enabled = true) => ({ label, accelerator, enabled, click: () => { picked = id; } });
  const menu = Menu.buildFromTemplate([
    item(t('copy'), 'copy', MAC ? 'Cmd+C' : 'Ctrl+Shift+C', hasSelection),
    item(t('paste'), 'paste', 'CmdOrCtrl+V'),
    item(t('selectAll'), 'selectAll', 'CmdOrCtrl+Shift+A'),
    { type: 'separator' },
    item(t('splitRight'), 'splitRight', 'CmdOrCtrl+Shift+D'),
    item(t('splitDown'), 'splitDown', 'CmdOrCtrl+Shift+E'),
    { type: 'separator' },
    item(t('clear'), 'clear', 'CmdOrCtrl+Shift+K'),
    item(t('closePane'), 'close', 'CmdOrCtrl+Shift+W'),
  ]);
  menu.popup({ window: win, callback: () => resolve(picked) });
}));

ipcMain.handle('init', () => ({
  shells: SHELLS.map(({ id, name }) => ({ id, name })),
  settings: { ...DEFAULT_SETTINGS, ...readJson('settings.json', {}) },
  session: ownsSession ? withLiveTeams(readJson('session.json', null)) : null,
  systemLang: systemLang(),
  mac: MAC,
}));
ipcMain.on('save-settings', (e, s) => writeJson('settings.json', s));
ipcMain.on('save-session', (e, s) => { if (ownsSession) writeJson('session.json', s); e.returnValue = true; });
ipcMain.on('set-title', (e, title) => { if (win) win.setTitle(title); });
ipcMain.on('set-chrome', (e, { color, symbolColor, background }) => {
  if (!win) return;
  if (!MAC) win.setTitleBarOverlay({ color, symbolColor, height: 38 });
  win.setBackgroundColor(background);
});
ipcMain.handle('pick-folder', async (e, start) => {
  const r = await dialog.showOpenDialog(win, { title: t('pickFolder'), defaultPath: start || os.homedir(), properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.on('flash', (e, on) => {
  if (MAC) { if (on) app.dock.bounce('informational'); return; }
  if (win && !win.isDestroyed()) win.flashFrame(!!on);
});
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

// ---------- Claude Code hooks ----------
// A small script in userData (stable path, also outside the asar) posts hook events to this
// local server. It only listens on loopback and every pane gets the per-run token through env.
const HOOK_SECRET = crypto.randomBytes(32);
// one token per pane, so a program can't pass itself off as another pane
const paneToken = (id) => crypto.createHmac('sha256', HOOK_SECRET).update(String(id)).digest('hex');
let hookPort = 0;
const hookServer = http.createServer((req, res) => {
  const id = Number(req.headers['x-multiterm-pane']);
  if (req.method !== 'POST' || !['/hook', '/mt'].includes(req.url) || !id || req.headers['x-multiterm-token'] !== paneToken(id)) {
    res.writeHead(403).end();
    return;
  }
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (d) => { body += d; if (body.length > 256 * 1024) req.destroy(); });
  req.on('end', () => {
    if (req.url === '/mt') { mtCall(id, body, res); return; }
    res.writeHead(204).end();
    let h;
    try { h = JSON.parse(body); } catch { return; }
    send('claude-hook', {
      id, agent: req.headers['x-multiterm-agent'] === 'codex' ? 'codex' : 'claude', event: h.hook_event_name, sessionId: h.session_id, cwd: h.cwd, message: h.message,
      type: h.notification_type, reason: h.reason, tool: h.tool_name,
    });
  });
});

// ---------- mt: panes controlled from inside a pane ----------
// The renderer owns the panes, so each call is relayed there and answered by request id.
// `wait` calls stay open until the pane is done (long poll), hence no fixed timeout here.
const mtPending = new Map();
let mtSeq = 0;
function mtCall(from, body, res) {
  const reply = (code, obj) => { if (!res.writableEnded) res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(obj)); };
  let msg;
  try { msg = JSON.parse(body); } catch { reply(400, { ok: false, error: t('mtNoJson') }); return; }
  if (!win || win.isDestroyed()) { reply(503, { ok: false, error: t('mtNoWindow') }); return; }
  const rid = ++mtSeq;
  mtPending.set(rid, reply);
  res.on('close', () => { if (mtPending.delete(rid)) send('mt-cancel', rid); }); // the caller gave up (Ctrl+C)
  send('mt-call', { rid, from, op: String(msg.op || ''), args: msg.args || {}, agent: ['claude', 'codex'].includes(msg.agent) ? msg.agent : '' });
}
ipcMain.on('mt-reply', (e, { rid, ok, result, error }) => {
  const reply = mtPending.get(rid);
  if (!reply) return;
  mtPending.delete(rid);
  reply(200, ok ? { ok: true, result } : { ok: false, error });
});

const mtBinDir = () => path.join(app.getPath('userData'), 'bin');
function installMt() {
  try {
    const dir = mtBinDir();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'mt.cjs'), fs.readFileSync(path.join(__dirname, 'mt.cjs')));
    fs.writeFileSync(path.join(dir, 'mt.cmd'), '@echo off\r\nwhere /q node || (echo mt needs Node.js on the PATH: https://nodejs.org 1>&2 & exit /b 1)\r\nnode "%~dp0mt.cjs" %*\r\n'); // PowerShell + CMD
    fs.writeFileSync(path.join(dir, 'mt'), '#!/bin/sh\nexec node "$(dirname "$0")/mt.cjs" "$@"\n'); // Git Bash, macOS
    fs.chmodSync(path.join(dir, 'mt'), 0o755);
    if (process.platform !== 'win32') {
      fs.mkdirSync(zshDir(), { recursive: true });
      fs.writeFileSync(path.join(zshDir(), '.zshenv'), fs.readFileSync(path.join(__dirname, 'zsh', '.zshenv')));
    }
  } catch (e) { console.error(e); }
}

// Agents started by MultiTerm get the hooks through `claude --settings`, so their status is exact
// even when the global hooks are off. (With global hooks on they are left out, else every event counts twice.)
const agentSettingsFile = () => path.join(app.getPath('userData'), 'agent-settings.json');
function installAgentSettings() {
  try { fs.writeFileSync(agentSettingsFile(), JSON.stringify({ hooks: agentHooks() }, null, 2)); } catch (e) { console.error(e); }
}
const agentHooks = () => Object.fromEntries(HOOK_EVENTS.map((ev) => [ev, [{ hooks: [{ type: 'command', command: `node "${hookScript()}"`, timeout: 3 }] }]]));
function globalHooksOn() {
  try {
    const hooks = readClaudeSettings().hooks || {};
    return HOOK_EVENTS.every((ev) => (hooks[ev] || []).some((m) => (m.hooks || []).some(isOurHook)));
  } catch { return false; }
}
ipcMain.handle('agent-settings', () => ({ file: hasNode() ? agentSettingsFile().replace(/\\/g, '/') : '', globalOn: globalHooksOn() }));

// ---------- team tab (see team.js) ----------
const teamPromptFile = (id) => path.join(app.getPath('userData'), 'team', `${id}.md`);
const teamSettingsFile = () => path.join(app.getPath('userData'), 'team-settings.json');
const slashes = (file) => file.replace(/\\/g, '/');
const codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
function installTeamFiles() {
  // Reading panes and the task list needs no approval. Not in here: run, send and keys, which could do anything.
  const cfg = { permissions: { allow: ['task', 'ls', 'read', 'wait'].map((op) => `Bash(mt ${op}:*)`) } };
  if (!globalHooksOn()) cfg.hooks = agentHooks();
  writeJson('team-settings.json', cfg);
  TEAM.installCodexProfile(codexHome(), hookScript());
}
ipcMain.handle('team-prepare', async (e, { dir, names, rounds }) => {
  try {
    const missing = ['node', 'claude', 'codex'].filter((name) => !onPath(name));
    if (missing.length) return { ok: false, error: t('teamMissing', { names: missing.join(', ') }) };
    if (!exists(dir)) return { ok: false, error: t('teamNoFolder', { dir }) };
    installTeamFiles();
    const id = `${new Date().toISOString().slice(5, 19).replace(/[-:]/g, '').replace('T', '-')}-${crypto.randomBytes(2).toString('hex')}`;
    const { shared, dirs, error } = await TEAM.prepareFolders(dir, id);
    fs.mkdirSync(path.dirname(teamPromptFile(id)), { recursive: true });
    const folders = t(shared ? 'teamFoldersShared' : 'teamFoldersOwn', { claude: names.claude, codex: names.codex, claudeDir: dirs.claude, codexDir: dirs.codex });
    fs.writeFileSync(teamPromptFile(id), t('teamPrompt', { claude: names.claude, codex: names.codex, folders, rounds }));
    return { ok: true, warning: error, team: { id, dir, shared, dirs, promptFile: slashes(teamPromptFile(id)), settingsFile: slashes(teamSettingsFile()) } };
  } catch (err) { return { ok: false, error: err.message }; }
});
// A team only comes back if its folders are still there: a pane without one would start in the home folder.
function withLiveTeams(ses) {
  if (!ses || !Array.isArray(ses.teams)) return ses;
  ses.teams = ses.teams.filter((x) => x && x.dirs && exists(x.promptFile) && ['chief', ...TEAM.WORKERS].every((role) => exists(x.dirs[role])));
  if (ses.teams.length) { try { installTeamFiles(); } catch (e) { console.error(e); } }
  return ses;
}

const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'PostToolUse', 'Notification', 'Stop', 'StopFailure', 'SessionEnd'];
const hookScript = () => path.join(app.getPath('userData'), 'claude-hook.cjs').replace(/\\/g, '/');
const claudeSettingsFile = () => process.env.MULTITERM_CLAUDE_SETTINGS || path.join(os.homedir(), '.claude', 'settings.json');
const isOurHook = (h) => /[\\/]claude-hook\.cjs/.test(h.command || '');
const withoutOurHooks = (list) => (list || [])
  .map((m) => ({ ...m, hooks: (m.hooks || []).filter((h) => !isOurHook(h)) }))
  .filter((m) => m.hooks.length);

function readClaudeSettings() {
  const file = claudeSettingsFile();
  return exists(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}
function installHookScript() {
  try { fs.writeFileSync(hookScript(), fs.readFileSync(path.join(__dirname, 'claude-hook.cjs'))); } catch (e) { console.error(e); }
}

ipcMain.handle('claude-hooks-get', () => {
  try {
    const hooks = readClaudeSettings().hooks || {};
    return { ok: true, node: hasNode(), on: HOOK_EVENTS.every((ev) => (hooks[ev] || []).some((m) => (m.hooks || []).some(isOurHook))) };
  } catch (err) { return { ok: false, on: false, error: err.message }; }
});
ipcMain.handle('claude-hooks-set', (e, on) => {
  const file = claudeSettingsFile();
  try {
    if (on && !hasNode()) throw new Error(t('hooksNoNode')); // every Claude session would show hook errors
    // A settings.json that doesn't parse throws here, before anything gets written.
    const cfg = readClaudeSettings();
    const hooks = cfg.hooks || {};
    for (const ev of HOOK_EVENTS) {
      const list = withoutOurHooks(hooks[ev]);
      if (on) list.push({ hooks: [{ type: 'command', command: `node "${hookScript()}"`, timeout: 3 }] });
      if (list.length) hooks[ev] = list; else delete hooks[ev];
    }
    cfg.hooks = hooks;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (exists(file)) fs.copyFileSync(file, `${file}.multiterm-backup`);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2));
    fs.renameSync(tmp, file);
    return { ok: true, on };
  } catch (err) { return { ok: false, on: !on, error: err.message }; }
});

app.whenReady().then(async () => {
  await loadLoginPath();
  // the page needs no camera, location, … – nothing it shows may ask for them
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  installHookScript();
  installMt();
  installAgentSettings();
  hookServer.once('error', (err) => { console.error(err); createWindow(); }); // works without hooks, just less exact
  hookServer.listen(0, '127.0.0.1', () => { hookPort = hookServer.address().port; createWindow(); });
});
app.on('window-all-closed', () => app.quit());
