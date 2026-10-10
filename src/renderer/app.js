'use strict';
// `api` is exposed globally by preload.js
const $ = (s) => document.querySelector(s);
const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };

const THEME = {
  background: '#0e1014', foreground: '#c9ced8',
  cursor: '#7aa2f7', cursorAccent: '#0e1014',
  selectionBackground: '#3a4a6b', selectionInactiveBackground: '#2a3242',
  black: '#1a1e25', red: '#f7768e', green: '#9ece6a', yellow: '#e0af68',
  blue: '#7aa2f7', magenta: '#bb9af7', cyan: '#7dcfff', white: '#c0c6d2',
  brightBlack: '#5c6475', brightRed: '#ff8fa3', brightGreen: '#b3e08a', brightYellow: '#f0c27f',
  brightBlue: '#94b6ff', brightMagenta: '#cdb2ff', brightCyan: '#9fdcff', brightWhite: '#e6e9ef',
};
const SEARCH_DECOR = {
  matchBackground: '#3b4261', matchBorder: '#3b4261', matchOverviewRuler: '#7aa2f7',
  activeMatchBackground: '#7aa2f755', activeMatchBorder: '#7aa2f7', activeMatchColorOverviewRuler: '#ff9e64',
};

let SHELLS = [];
let settings = {};
const tabs = [];
const panes = new Map();
let activeTab = null;
let paneSeq = 0, tabSeq = 0;

// =====================================================================
// layout tree:  { type:'leaf', paneId }  |  { type:'split', dir:'row'|'col', ratio, a, b }
// =====================================================================
const leaf = (paneId) => ({ type: 'leaf', paneId });

function findNode(node, paneId, parent = null) {
  if (!node) return null;
  if (node.type === 'leaf') return node.paneId === paneId ? { node, parent } : null;
  return findNode(node.a, paneId, node) || findNode(node.b, paneId, node);
}
function leaves(node, out = []) {
  if (!node) return out;
  if (node.type === 'leaf') out.push(panes.get(node.paneId));
  else { leaves(node.a, out); leaves(node.b, out); }
  return out.filter(Boolean);
}

// =====================================================================
// panes
// =====================================================================
function termOptions() {
  return {
    fontFamily: settings.fontFamily,
    fontSize: settings.fontSize,
    lineHeight: settings.lineHeight,
    cursorStyle: settings.cursorStyle,
    cursorBlink: true,
    cursorInactiveStyle: 'outline',
    scrollback: settings.scrollback,
    theme: THEME,
    allowProposedApi: true,
    rightClickSelectsWord: false,
    drawBoldTextInBrightColors: true,
    fastScrollModifier: 'alt',
    windowsPty: { backend: 'conpty' },
  };
}

const ICONS = {
  splitRight: '<svg viewBox="0 0 16 16"><rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M8 3v10"/></svg>',
  splitDown: '<svg viewBox="0 0 16 16"><rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 8h11"/></svg>',
  zoom: '<svg viewBox="0 0 16 16"><path d="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3"/></svg>',
  close: '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
};

// opts: { shellId, cwd, command, kind: 'shell' | 'claude' }
function createPane(tab, opts = {}) {
  const id = ++paneSeq;
  const shellId = opts.shellId || settings.defaultShell;
  const root = el('div', 'pane');
  const head = el('div', 'ph');
  head.innerHTML = `<span class="dot"></span><span class="pt"></span><span class="pf"></span><span class="ptime"></span>
    <span class="pa">${['splitRight', 'splitDown', 'zoom', 'close'].map((a) => `<button data-a="${a}">${ICONS[a]}</button>`).join('')}</span>`;
  const btnTitles = { splitRight: 'Rechts teilen (Ctrl+Shift+D)', splitDown: 'Unten teilen (Ctrl+Shift+E)', zoom: 'Maximieren (Ctrl+Shift+Enter)', close: 'Schließen (Ctrl+Shift+W)' };
  head.querySelectorAll('button').forEach((b) => { b.title = btnTitles[b.dataset.a]; });
  const host = el('div', 'host');
  root.append(head, host);

  const term = new Terminal(termOptions());
  const fit = new FitAddon.FitAddon();
  const search = new SearchAddon.SearchAddon();
  term.loadAddon(fit);
  term.loadAddon(search);
  term.loadAddon(new WebLinksAddon.WebLinksAddon((ev, uri) => { if (ev.ctrlKey) api.openExternal(uri); }));
  term.loadAddon(new Unicode11Addon.Unicode11Addon());
  term.unicode.activeVersion = '11';

  const pane = {
    id, tab, shellId, shellName: shellLabel(shellId), title: '',
    cwd: opts.cwd || null, command: opts.command || null, kind: opts.kind || 'shell',
    term, fit, search, el: root, head, host,
    opened: false, spawned: false, exited: false, closed: false, touched: false,
    status: 'idle', lastIn: 0, lastResize: 0, lastActive: 0, workStart: 0, spawnedAt: 0, lastNotify: 0,
  };
  panes.set(id, pane);
  updateHeader(pane);

  head.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-a]');
    if (!b) return;
    if (b.dataset.a === 'zoom') { focusPane(pane); toggleZoom(); } else runAction(b.dataset.a, pane);
  });
  head.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) { focusPane(pane); toggleZoom(); } });

  term.attachCustomKeyEventHandler((e) => onTermKey(e, pane));
  term.onData((d) => {
    if (pane.exited) { if (d === '\r') closePane(pane); return; }
    pane.lastIn = Date.now();
    api.input(id, d);
  });
  term.onResize(({ cols, rows }) => { pane.lastResize = Date.now(); api.resize(id, cols, rows); });
  term.onTitleChange((t) => { pane.title = t; updateHeader(pane); renderTabBar(); });
  // Claude Code (and other tools) signal "I need you" via bell or OSC 9 / 777 notifications
  term.onBell(() => needsYou(pane, 'bell'));
  // OSC 9 = iTerm2-style message; "9;4;…" etc. are ConEmu progress/subcommands, not a call for attention
  term.parser.registerOscHandler(9, (d) => { if (!/^\d+;/.test(d)) needsYou(pane, 'bell', d); return true; });
  // OSC 777 = "notify;<title>;<body>"
  term.parser.registerOscHandler(777, (d) => {
    const [kind, title, ...body] = d.split(';');
    if (kind === 'notify') needsYou(pane, 'bell', body.join(';') || title);
    return true;
  });
  term.onSelectionChange(() => {
    if (settings.copyOnSelect && term.hasSelection()) api.clipWrite(term.getSelection());
  });

  root.addEventListener('mousedown', () => focusPane(pane, false), true);
  root.addEventListener('contextmenu', (e) => onContextMenu(e, pane));
  root.addEventListener('dragover', (e) => e.preventDefault());
  root.addEventListener('drop', (e) => {
    e.preventDefault();
    const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
    if (paths.length) { term.paste(paths.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(' ')); term.focus(); }
  });

  // Fit (and open/spawn lazily) whenever the pane's box changes. This also covers
  // tab switches, window resizes, divider drags and zooming.
  pane.ro = new ResizeObserver(() => scheduleFit(pane));
  pane.ro.observe(host);
  return pane;
}

const fitQueue = new Set();
function scheduleFit(pane) {
  if (!fitQueue.size) requestAnimationFrame(() => { const q = [...fitQueue]; fitQueue.clear(); q.forEach(fitPane); });
  fitQueue.add(pane);
}

function fitPane(pane) {
  if (pane.closed || !pane.host.isConnected) return;
  if (pane.host.clientWidth < 20 || pane.host.clientHeight < 20) return; // hidden tab / detached
  if (!pane.opened) {
    // Opening only once the element is visible gives xterm correct font metrics,
    // which is what keeps mouse selection aligned with the text.
    pane.term.open(pane.host);
    pane.opened = true;
    try {
      const gl = new WebglAddon.WebglAddon();
      gl.onContextLoss(() => gl.dispose());
      pane.term.loadAddon(gl);
    } catch { /* falls back to the DOM renderer */ }
    if (pane.tab === activeTab && pane.tab.activePane === pane.id) pane.term.focus();
  }
  try { pane.fit.fit(); } catch {}
  if (!pane.spawned) spawnPty(pane);
}

async function spawnPty(pane) {
  pane.spawned = true;
  const r = await api.spawn({ id: pane.id, shellId: pane.shellId, cols: pane.term.cols, rows: pane.term.rows, cwd: pane.cwd, command: pane.command });
  if (!r.ok) {
    pane.exited = true;
    setStatus(pane, 'exited');
    pane.term.write(`\x1b[31mShell konnte nicht gestartet werden: ${r.error}\x1b[0m\r\n\x1b[90m[Enter schließt das Pane]\x1b[0m`);
    return;
  }
  pane.spawnedAt = Date.now();
  pane.shellId = r.shell.id;
  pane.shellName = r.shell.name;
  pane.cwd = r.cwd;
  if (r.home) homeDir = r.home;
  updateHeader(pane);
  renderTabBar();
}

// =====================================================================
// status: working / idle / attention — derived from output activity
// =====================================================================
const IDLE_AFTER_MS = 2500;   // no output for this long => no longer working
const MIN_WORK_MS = 3000;     // only report "fertig" after real work, not after a prompt redraw

function noteOutput(p) {
  const now = Date.now();
  // ignore output that is just the echo of typing, a resize redraw or shell startup
  if (now - p.lastIn < 400 || now - p.lastResize < 800 || !p.spawnedAt || now - p.spawnedAt < 1500) return;
  if (p.status !== 'working') { p.workStart = now; setStatus(p, 'working'); }
  p.lastActive = now;
}

const isWatched = (p) => document.hasFocus() && p.tab === activeTab && p.tab.activePane === p.id;

function needsYou(p, reason, message) {
  if (p.closed) return;
  if (isWatched(p)) { setStatus(p, 'idle'); return; }
  setStatus(p, 'attention');
  if (document.hasFocus()) return;
  api.flash(true);
  const now = Date.now();
  if (!settings.notify || now - p.lastNotify < 10000) return;
  p.lastNotify = now;
  // title says which session and why, body where it lives (+ the tool's own message, e.g. Claude's permission prompt)
  const who = p.kind === 'claude' ? `Claude · ${folderName(p.cwd) || paneLabel(p)}` : paneLabel(p);
  const title = `${who} ${reason === 'bell' ? 'braucht dich' : 'ist fertig'}`;
  const task = p.kind === 'claude' && paneLabel(p) !== 'Claude' ? paneLabel(p) : '';
  const where = `Tab „${tabLabel(p.tab)}“${p.cwd ? ' · ' + p.cwd : ''}`;
  const body = [message && message.trim(), task, where].filter(Boolean).join('\n');
  api.notify(p.id, title, body);
}
api.onNotifyClick((id) => {
  const p = panes.get(id);
  if (p && !p.closed) { activateTab(p.tab); focusPane(p); }
});

function setStatus(p, status) {
  if (p.status === status) return;
  p.status = status;
  p.el.dataset.status = status;
  updateHeader(p);
  renderTabBar();
}

setInterval(() => {
  const now = Date.now();
  for (const p of panes.values()) {
    if (p.status !== 'working') continue;
    if (now - p.lastActive > IDLE_AFTER_MS) {
      if (p.lastActive - p.workStart >= MIN_WORK_MS) needsYou(p, 'done'); else setStatus(p, 'idle');
    } else updateHeader(p);
  }
}, 500);

window.addEventListener('focus', () => {
  api.flash(false);
  const p = activePane();
  if (p && p.status === 'attention') setStatus(p, 'idle');
});

function paneLabel(p) {
  const t = cleanTitle(p.title);
  if (t && !/^(powershell|pwsh|cmd|bash|wsl|claude)$/i.test(t)) return t;
  return p.kind === 'claude' ? 'Claude' : p.shellName;
}
// the home folder shows as "~" instead of the user name, which says nothing about the pane
let homeDir = '';
const trimDir = (dir) => dir.replace(/[\\/]+$/, '').toLowerCase();
const folderName = (dir) => {
  if (!dir) return '';
  if (homeDir && trimDir(dir) === trimDir(homeDir)) return '~';
  return dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || dir;
};
const fmtDur = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function updateHeader(p) {
  const h = p.head;
  h.querySelector('.pt').textContent = paneLabel(p);
  const pf = h.querySelector('.pf');
  pf.textContent = folderName(p.cwd);
  pf.title = p.cwd || '';
  const time = { working: () => fmtDur(Date.now() - p.workStart), attention: () => 'fertig', exited: () => 'beendet' }[p.status];
  h.querySelector('.ptime').textContent = time ? time() : '';
}

function destroyPane(pane) {
  pane.closed = true;
  fitQueue.delete(pane);
  pane.ro.disconnect();
  api.kill(pane.id);
  try { pane.term.dispose(); } catch {}
  pane.el.remove();
  panes.delete(pane.id);
  if (searchPane === pane) closeSearch(false);
}

function focusPane(pane, focusTerm = true) {
  const tab = pane.tab;
  tab.activePane = pane.id;
  leaves(tab.root).forEach((p) => p.el.classList.toggle('active', p === pane));
  if (pane.status === 'attention') setStatus(pane, 'idle');
  if (focusTerm && pane.opened) pane.term.focus();
  if (tab === activeTab) updateWindowTitle();
  renderTabBar();
}

const activePane = () => (activeTab ? panes.get(activeTab.activePane) : null);

function splitPane(pane, dir) {
  if (!pane) return;
  const tab = pane.tab;
  const found = findNode(tab.root, pane.id);
  if (!found) return;
  // splitting a Claude pane gives a plain shell in the same project folder
  const fresh = createPane(tab, { shellId: pane.kind === 'claude' ? settings.defaultShell : pane.shellId, cwd: pane.cwd });
  const node = found.node;
  delete node.paneId;
  Object.assign(node, { type: 'split', dir, ratio: 0.5, a: leaf(pane.id), b: leaf(fresh.id) });
  tab.zoomed = null;
  renderTab(tab);
  focusPane(fresh);
}

function closePane(pane) {
  if (!pane || pane.closed) return;
  const tab = pane.tab;
  const found = findNode(tab.root, pane.id);
  destroyPane(pane);
  if (!found || !found.parent) { removeTab(tab); return; }
  const { node, parent } = found;
  const sibling = parent.a === node ? parent.b : parent.a;
  for (const k of Object.keys(parent)) delete parent[k];
  Object.assign(parent, sibling);
  if (tab.zoomed === pane.id) tab.zoomed = null;
  if (tab.activePane === pane.id) tab.activePane = leaves(parent)[0].id;
  renderTab(tab);
  focusPane(panes.get(tab.activePane), tab === activeTab);
}

function toggleZoom() {
  const pane = activePane();
  if (!pane) return;
  const tab = pane.tab;
  if (leaves(tab.root).length < 2 && !tab.zoomed) return;
  tab.zoomed = tab.zoomed ? null : pane.id;
  renderTab(tab);
  pane.term.focus();
}

function focusDirection(dir) {
  const cur = activePane();
  if (!cur || cur.tab.zoomed) return;
  const a = cur.el.getBoundingClientRect();
  let best = null, bestScore = Infinity;
  for (const p of leaves(cur.tab.root)) {
    if (p === cur) continue;
    const b = p.el.getBoundingClientRect();
    let gap, off;
    if (dir === 'left') { if (b.right > a.left + 8) continue; gap = a.left - b.right; off = overlap(a.top, a.bottom, b.top, b.bottom); }
    if (dir === 'right') { if (b.left < a.right - 8) continue; gap = b.left - a.right; off = overlap(a.top, a.bottom, b.top, b.bottom); }
    if (dir === 'up') { if (b.bottom > a.top + 8) continue; gap = a.top - b.bottom; off = overlap(a.left, a.right, b.left, b.right); }
    if (dir === 'down') { if (b.top < a.bottom - 8) continue; gap = b.top - a.bottom; off = overlap(a.left, a.right, b.left, b.right); }
    const score = gap + off;
    if (score < bestScore) { bestScore = score; best = p; }
  }
  if (best) focusPane(best);
}
// 0 when the ranges overlap, otherwise the distance between them (penalised)
function overlap(a1, a2, b1, b2) { return Math.max(0, Math.max(a1, b1) - Math.min(a2, b2)) * 2; }

// =====================================================================
// clipboard
// =====================================================================
function copySelection(pane) {
  const text = pane.term.getSelection();
  if (!text) return false;
  api.clipWrite(text);
  pane.term.clearSelection();
  toast('Kopiert');
  return true;
}
async function pasteInto(pane) {
  const text = await api.clipRead();
  if (text && !pane.exited) pane.term.paste(text); // handles bracketed paste + line endings
  pane.term.focus();
}

async function onContextMenu(e, pane) {
  e.preventDefault();
  focusPane(pane);
  const term = pane.term;
  if (settings.rightClick === 'smart') {
    if (term.hasSelection()) copySelection(pane); else pasteInto(pane);
    return;
  }
  const action = await api.contextMenu({ hasSelection: term.hasSelection() });
  runAction(action, pane);
}

function runAction(action, pane = activePane()) {
  if (!pane) return;
  switch (action) {
    case 'copy': copySelection(pane); break;
    case 'paste': pasteInto(pane); break;
    case 'selectAll': pane.term.selectAll(); break;
    case 'clear': pane.term.clear(); break;
    case 'splitRight': splitPane(pane, 'row'); break;
    case 'splitDown': splitPane(pane, 'col'); break;
    case 'close': closePane(pane); break;
  }
}

// =====================================================================
// keyboard
// =====================================================================
function onTermKey(e, pane) {
  if (e.type !== 'keydown') return true;
  pane.touched = true; // only real typing counts — xterm also sends automatic replies via onData
  const k = e.key.toLowerCase();
  const ctrl = e.ctrlKey && !e.altKey;

  // Ctrl+C copies only when something is selected — otherwise it stays SIGINT.
  if (ctrl && !e.shiftKey && k === 'c' && pane.term.hasSelection()) { e.preventDefault(); copySelection(pane); return false; }
  if ((ctrl && e.shiftKey && k === 'c') || (ctrl && k === 'insert')) { e.preventDefault(); copySelection(pane); return false; }
  // preventDefault stops the browser's own paste event, otherwise xterm pastes a second time
  if ((ctrl && k === 'v') || (e.shiftKey && k === 'insert')) { e.preventDefault(); pasteInto(pane); return false; }

  if (handleShortcut(e)) { e.preventDefault(); e.stopPropagation(); return false; }
  return true;
}

function handleShortcut(e) {
  const k = e.key.toLowerCase();
  const ctrl = e.ctrlKey, shift = e.shiftKey, alt = e.altKey;

  if (ctrl && shift && !alt) {
    switch (k) {
      case 't': newTab(); return true;
      case 'w': closePane(activePane()); return true;
      case 'd': splitPane(activePane(), 'row'); return true;
      case 'e': splitPane(activePane(), 'col'); return true;
      case 'f': openSearch(); return true;
      case 'k': activePane()?.term.clear(); return true;
      case 'a': activePane()?.term.selectAll(); return true;
      case 'enter': toggleZoom(); return true;
      case 'tab': cycleTab(-1); return true;
      case 'n': addClaudeSession(); return true;
      case 'g': if (activeTab) regrid(activeTab); return true;
    }
  }
  if (ctrl && !shift && !alt) {
    if (k === 'tab') { cycleTab(1); return true; }
    if (/^Digit[1-9]$/.test(e.code)) { const t = tabs[Math.min(+e.code.slice(5), tabs.length) - 1]; if (t) activateTab(t); return true; }
    if (k === '+' || k === '=' || e.code === 'NumpadAdd') { setFontSize(settings.fontSize + 1); return true; }
    if (k === '-' || e.code === 'NumpadSubtract') { setFontSize(settings.fontSize - 1); return true; }
    if (e.code === 'Digit0' || e.code === 'Numpad0') { setFontSize(14); return true; }
    if (k === ',') { openSettings(); return true; }
  }
  if (alt && !ctrl && !shift) {
    const dir = { arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down' }[k];
    if (dir) { focusDirection(dir); return true; }
  }
  return false;
}

// Shortcuts when focus is outside a terminal (tab bar, empty area, ...)
document.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('.xterm')) return; // handled by onTermKey
  if (e.key === 'Escape') {
    if (!$('#settings').hidden) { closeSettings(); return; }
    if (!$('#shell-menu').hidden) { hideMenu(); return; }
  }
  if (e.target.matches('input, select, textarea')) return;
  if (handleShortcut(e)) e.preventDefault();
});

function setFontSize(size) {
  settings.fontSize = Math.max(8, Math.min(32, size));
  applySettings();
  saveSettings();
  toast(`Schriftgröße ${settings.fontSize}`);
}

// =====================================================================
// tabs
// =====================================================================
function shellLabel(id) { return (SHELLS.find((s) => s.id === id) || SHELLS[0] || { name: 'Shell' }).name; }

function newTab(opts = {}, layout = null, title = null, activate = true) {
  const tab = { id: ++tabSeq, root: null, activePane: null, zoomed: null, customTitle: title || null, view: el('div', 'tab-view') };
  tab.view.hidden = true;
  $('#workspace').appendChild(tab.view);
  tabs.push(tab);
  const build = (l) => (l && l.dir
    ? { type: 'split', dir: l.dir, ratio: l.ratio || 0.5, a: build(l.a), b: build(l.b) }
    : leaf(createPane(tab, l ? restoreOpts(l) : opts).id));
  tab.root = build(layout);
  tab.activePane = leaves(tab.root)[0].id;
  renderTab(tab);
  if (activate) activateTab(tab); else renderTabBar();
  return tab;
}

function activateTab(tab) {
  activeTab = tab;
  for (const t of tabs) t.view.hidden = t !== tab;
  renderTabBar();
  updateWindowTitle();
  closeSearch(false);
  const p = panes.get(tab.activePane);
  if (p) focusPane(p, false);
  requestAnimationFrame(() => { if (p && p.opened) p.term.focus(); });
}

function cycleTab(step) {
  if (tabs.length < 2) return;
  const i = tabs.indexOf(activeTab);
  activateTab(tabs[(i + step + tabs.length) % tabs.length]);
}

function closeTab(tab) {
  leaves(tab.root).forEach(destroyPane);
  removeTab(tab);
}
function removeTab(tab) {
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  tabs.splice(i, 1);
  tab.view.remove();
  if (!tabs.length) { window.close(); return; }
  if (activeTab === tab) activateTab(tabs[Math.min(i, tabs.length - 1)]);
  else renderTabBar();
}

function renderTab(tab) {
  const nodes = tab.zoomed && panes.has(tab.zoomed) ? panes.get(tab.zoomed).el : buildNode(tab.root);
  tab.view.replaceChildren(nodes);
  tab.view.classList.toggle('multi', leaves(tab.root).length > 1 && !tab.zoomed);
  leaves(tab.root).forEach((p) => p.el.classList.toggle('active', p.id === tab.activePane));
  renderTabBar();
}

function buildNode(node) {
  if (node.type === 'leaf') return panes.get(node.paneId).el;
  const wrap = el('div', `split ${node.dir}`);
  const a = el('div', 'child'), b = el('div', 'child'), d = el('div', 'divider');
  const apply = () => { a.style.flex = `${node.ratio} 1 0`; b.style.flex = `${1 - node.ratio} 1 0`; };
  apply();
  a.appendChild(buildNode(node.a));
  b.appendChild(buildNode(node.b));
  d.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const row = node.dir === 'row';
    const rect = wrap.getBoundingClientRect();
    document.body.classList.add(row ? 'resizing-row' : 'resizing-col');
    d.classList.add('dragging');
    const move = (ev) => {
      const r = row ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height;
      node.ratio = Math.max(0.08, Math.min(0.92, r));
      apply();
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.body.classList.remove('resizing-row', 'resizing-col');
      d.classList.remove('dragging');
      activePane()?.term.focus();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
  d.addEventListener('dblclick', () => { node.ratio = 0.5; apply(); });
  wrap.append(a, d, b);
  return wrap;
}

function cleanTitle(t) {
  if (!t) return '';
  // drop "Administrator:" and leading status glyphs like Claude's ✳ / spinner — the dot shows status
  t = t.replace(/^Administrator:\s*/i, '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
  if (/\.exe$/i.test(t) || /^[a-z]:\\/i.test(t)) t = t.split(/[\\/]/).pop().replace(/\.exe$/i, '');
  return t;
}
function tabLabel(tab) {
  if (tab.customTitle) return tab.customTitle;
  const all = leaves(tab.root);
  if (all.filter((p) => p.kind === 'claude').length > 1) return 'Claude';
  const p = panes.get(tab.activePane);
  return p ? paneLabel(p) : 'Terminal';
}
function updateWindowTitle() { if (activeTab) api.setTitle(`${tabLabel(activeTab)} — MultiTerm`); }

let renaming = null;
function renderTabBar() {
  if (renaming) return;
  const bar = $('#tabs');
  bar.replaceChildren();
  for (const tab of tabs) {
    const t = el('div', 'tab' + (tab === activeTab ? ' active' : ''));
    const label = el('span', 'label');
    label.textContent = tabLabel(tab);
    t.title = label.textContent + '\nDoppelklick: umbenennen · Mittelklick: schließen';
    const all = leaves(tab.root);
    const state = all.some((p) => p.status === 'attention') ? 'attention' : all.some((p) => p.status === 'working') ? 'working' : '';
    if (state) t.appendChild(el('span', `tdot ${state}`));
    t.appendChild(label);
    const n = all.length;
    if (n > 1) { const c = el('span', 'count'); c.textContent = tab.zoomed ? `${n} ⤢` : n; t.appendChild(c); }
    const x = el('button', 'close');
    x.innerHTML = '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
    x.title = 'Tab schließen';
    x.addEventListener('mousedown', (e) => e.stopPropagation());
    x.addEventListener('click', () => closeTab(tab));
    t.appendChild(x);
    t.addEventListener('mousedown', (e) => { if (e.button === 0 && tab !== activeTab) activateTab(tab); });
    t.addEventListener('auxclick', (e) => { if (e.button === 1) closeTab(tab); });
    t.addEventListener('dblclick', () => startRename(tab, t, label));
    bar.appendChild(t);
  }
  if (activeTab) updateWindowTitle();
}

function startRename(tab, tabEl, label) {
  renaming = tab;
  const input = el('input');
  input.value = tabLabel(tab);
  label.replaceWith(input);
  input.focus();
  input.select();
  const done = (commit) => {
    if (renaming !== tab) return;
    renaming = null;
    if (commit) tab.customTitle = input.value.trim() || null;
    renderTabBar();
    activePane()?.term.focus();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') done(true);
    if (e.key === 'Escape') done(false);
    e.stopPropagation();
  });
  input.addEventListener('blur', () => done(true));
}

// =====================================================================
// menus (shell picker + Claude launcher)
// =====================================================================
// items: { label, hint, onClick, extra: { label, title, onClick } } | 'sep' | { header }
let menuAnchor = null;
function showMenu(anchor, items) {
  const menu = $('#shell-menu');
  menu.replaceChildren();
  for (const it of items) {
    if (it === 'sep') { menu.appendChild(el('div', 'sep')); continue; }
    if (it.header) { const h = el('div', 'mhead'); h.textContent = it.header; menu.appendChild(h); continue; }
    const row = el('div', 'mrow');
    const b = el('button', 'mmain');
    const l = el('span', 'mlabel'); l.textContent = it.label;
    b.appendChild(l);
    if (it.hint) { const h = el('span', 'hint'); h.textContent = it.hint; b.appendChild(h); }
    if (it.title) b.title = it.title;
    b.addEventListener('click', () => { hideMenu(); it.onClick(); });
    row.appendChild(b);
    if (it.extra) {
      const x = el('button', 'mextra');
      x.textContent = it.extra.label;
      x.title = it.extra.title || '';
      x.addEventListener('click', () => { hideMenu(); it.extra.onClick(); });
      row.appendChild(x);
    }
    menu.appendChild(row);
  }
  menuAnchor = anchor;
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${r.bottom + 6}px`;
}
function hideMenu() { $('#shell-menu').hidden = true; menuAnchor = null; }
function toggleMenu(anchor, items) { if (menuAnchor === anchor) hideMenu(); else showMenu(anchor, items()); }
document.addEventListener('mousedown', (e) => {
  if (menuAnchor && !e.target.closest('#shell-menu') && !menuAnchor.contains(e.target)) hideMenu();
});

const shellItems = () => SHELLS.map((s) => ({
  label: s.name, hint: s.id === settings.defaultShell ? 'Standard' : '', onClick: () => newTab({ shellId: s.id }),
}));

const claudeItems = () => {
  const items = [
    { label: 'Neue Session in Ordner…', hint: 'Ctrl+Shift+N', onClick: () => addClaudeSession() },
    { label: 'Raster anordnen', hint: 'Ctrl+Shift+G', onClick: () => activeTab && regrid(activeTab) },
  ];
  const recent = (settings.recentFolders || []).slice(0, 8);
  if (recent.length) {
    items.push('sep', { header: 'Zuletzt' });
    for (const dir of recent) {
      items.push({
        label: folderName(dir), title: dir, onClick: () => addClaudeSession(dir),
        extra: { label: 'fortsetzen', title: 'claude --continue (letzte Unterhaltung in diesem Ordner)', onClick: () => addClaudeSession(dir, true) },
      });
    }
  }
  return items;
};

$('#new-tab').addEventListener('click', () => newTab());
$('#shell-pick').addEventListener('click', (e) => toggleMenu(e.currentTarget, shellItems));
$('#claude-btn').addEventListener('click', (e) => toggleMenu(e.currentTarget, claudeItems));

// =====================================================================
// Claude sessions + grid
// =====================================================================
async function addClaudeSession(cwd, resume = false) {
  if (!cwd) {
    cwd = await api.pickFolder((settings.recentFolders || [])[0]);
    if (!cwd) return;
  }
  settings.recentFolders = [cwd, ...(settings.recentFolders || []).filter((d) => d.toLowerCase() !== cwd.toLowerCase())].slice(0, 12);
  saveSettings();
  const opts = { shellId: settings.claudeShell, cwd, command: resume ? 'claude --continue' : 'claude', kind: 'claude' };

  const tab = activeTab;
  if (!tab) { newTab(opts); return; }
  const current = leaves(tab.root);
  const fresh = createPane(tab, opts);
  if (current.length === 1 && current[0].kind !== 'claude' && !current[0].touched) {
    // the tab only holds an unused shell: replace it instead of squeezing next to it
    tab.root = leaf(fresh.id);
    destroyPane(current[0]);
    renderTab(tab);
  } else {
    regrid(tab, [...current, fresh]);
  }
  focusPane(fresh);
}

// Even grid: 2 → side by side, 3 → three columns, 4 → 2×2, 5–6 → 3×2, 7–9 → 3×3 ...
function regrid(tab, list = leaves(tab.root)) {
  const n = list.length;
  if (!n) return;
  const cols = n <= 3 ? n : Math.ceil(Math.sqrt(n));
  const chain = (nodes, dir) => (nodes.length === 1 ? nodes[0]
    : { type: 'split', dir, ratio: 1 / nodes.length, a: nodes[0], b: chain(nodes.slice(1), dir) });
  const rows = [];
  for (let i = 0; i < n; i += cols) rows.push(chain(list.slice(i, i + cols).map((p) => leaf(p.id)), 'row'));
  tab.root = chain(rows, 'col');
  tab.zoomed = null;
  renderTab(tab);
}

// =====================================================================
// search
// =====================================================================
let searchPane = null;
const searchInput = $('#search-input');

function openSearch() {
  const pane = activePane();
  if (!pane) return;
  if (searchPane && searchPane !== pane) searchPane.search.clearDecorations();
  searchPane = pane;
  const box = $('#search');
  const r = pane.el.getBoundingClientRect();
  box.hidden = false;
  box.style.top = `${r.top + 8}px`;
  box.style.left = `${Math.max(r.left + 8, r.right - box.offsetWidth - 22)}px`;
  const sel = pane.term.getSelection();
  if (sel && !sel.includes('\n')) searchInput.value = sel;
  searchInput.focus();
  searchInput.select();
  if (!pane.searchHooked) {
    pane.searchHooked = true;
    pane.search.onDidChangeResults(({ resultIndex, resultCount }) => {
      if (searchPane !== pane) return;
      $('#search-count').textContent = resultCount ? `${resultIndex + 1}/${resultCount}` : (searchInput.value ? '0' : '');
    });
  }
  runSearch(true);
}
function runSearch(forward, incremental = false) {
  if (!searchPane) return;
  const q = searchInput.value;
  if (!q) { searchPane.search.clearDecorations(); $('#search-count').textContent = ''; return; }
  const opts = { decorations: SEARCH_DECOR, incremental };
  forward ? searchPane.search.findNext(q, opts) : searchPane.search.findPrevious(q, opts);
}
function closeSearch(refocus = true) {
  const box = $('#search');
  if (box.hidden) return;
  box.hidden = true;
  if (searchPane && !searchPane.closed) {
    searchPane.search.clearDecorations();
    if (refocus) searchPane.term.focus();
  }
  searchPane = null;
}
searchInput.addEventListener('input', () => runSearch(true, true));
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); runSearch(!e.shiftKey); }
  if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
  e.stopPropagation();
});
$('#search-next').addEventListener('click', () => runSearch(true));
$('#search-prev').addEventListener('click', () => runSearch(false));
$('#search-close').addEventListener('click', () => closeSearch());

// =====================================================================
// settings
// =====================================================================
function applySettings() {
  for (const p of panes.values()) {
    const o = p.term.options;
    o.fontFamily = settings.fontFamily;
    o.fontSize = settings.fontSize;
    o.lineHeight = settings.lineHeight;
    o.cursorStyle = settings.cursorStyle;
    scheduleFit(p);
  }
}
const saveSettings = () => api.saveSettings(settings);

function openSettings() {
  for (const [id, key] of [['#s-shell', 'defaultShell'], ['#s-cshell', 'claudeShell']]) {
    const sel = $(id);
    sel.replaceChildren(...SHELLS.map((s) => { const o = el('option'); o.value = s.id; o.textContent = s.name; return o; }));
    sel.value = settings[key];
  }
  $('#s-notify').checked = settings.notify;
  $('#s-font').value = settings.fontFamily;
  $('#s-size').value = settings.fontSize;
  $('#s-cursor').value = settings.cursorStyle;
  $('#s-rclick').value = settings.rightClick;
  $('#s-cos').checked = settings.copyOnSelect;
  $('#s-restore').checked = settings.restoreSession;
  $('#settings').hidden = false;
}
function closeSettings() { $('#settings').hidden = true; activePane()?.term.focus(); }

const bindSetting = (sel, key, read = (e) => e.value) =>
  $(sel).addEventListener('change', (ev) => { settings[key] = read(ev.target); applySettings(); saveSettings(); });
bindSetting('#s-shell', 'defaultShell');
bindSetting('#s-cshell', 'claudeShell');
bindSetting('#s-notify', 'notify', (e) => e.checked);
bindSetting('#s-font', 'fontFamily', (e) => e.value.trim() || "'Cascadia Mono', Consolas, monospace");
bindSetting('#s-size', 'fontSize', (e) => Math.max(8, Math.min(32, +e.value || 14)));
bindSetting('#s-cursor', 'cursorStyle');
bindSetting('#s-rclick', 'rightClick');
bindSetting('#s-cos', 'copyOnSelect', (e) => e.checked);
bindSetting('#s-restore', 'restoreSession', (e) => e.checked);
$('#open-settings').addEventListener('click', openSettings);
$('#settings').addEventListener('mousedown', (e) => { if (e.target.id === 'settings' || e.target.closest('[data-close]')) closeSettings(); });

// =====================================================================
// misc
// =====================================================================
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1100);
}

api.onData(({ id, data }) => { const p = panes.get(id); if (p) { p.term.write(data); noteOutput(p); } });
api.onExit(({ id, exitCode }) => {
  const p = panes.get(id);
  if (!p || p.closed) return;
  if (!exitCode) { closePane(p); return; }
  p.exited = true;
  setStatus(p, 'exited');
  p.term.write(`\r\n\x1b[90m[Prozess beendet mit Code ${exitCode} – Enter schließt das Pane]\x1b[0m`);
});

// Restored Claude panes continue their last conversation. If several panes share a
// folder, `--continue` would open the same conversation twice, so they get the picker.
let restoreFolderCount = new Map();
function countClaudeFolders(layouts) {
  const m = new Map();
  const walk = (l) => { if (!l) return; if (l.dir) { walk(l.a); walk(l.b); } else if (l.kind === 'claude' && l.cwd) m.set(l.cwd, (m.get(l.cwd) || 0) + 1); };
  layouts.forEach(walk);
  return m;
}
function restoreOpts(l) {
  if (l.kind !== 'claude') return { shellId: l.shell, cwd: l.cwd };
  const flag = (restoreFolderCount.get(l.cwd) || 0) > 1 ? '--resume' : '--continue';
  return { shellId: l.shell, cwd: l.cwd, kind: 'claude', command: `claude ${flag}` };
}

function serialize(node) {
  if (node.type === 'leaf') {
    const p = panes.get(node.paneId);
    return p ? { shell: p.shellId, cwd: p.cwd, kind: p.kind } : {};
  }
  return { dir: node.dir, ratio: +node.ratio.toFixed(3), a: serialize(node.a), b: serialize(node.b) };
}
window.addEventListener('beforeunload', () => {
  api.saveSession({ active: tabs.indexOf(activeTab), tabs: tabs.map((t) => ({ title: t.customTitle, layout: serialize(t.root) })) });
});

(async function init() {
  const boot = await api.init();
  SHELLS = boot.shells;
  settings = boot.settings;
  if (!SHELLS.some((s) => s.id === settings.defaultShell)) settings.defaultShell = SHELLS[0].id;
  if (!SHELLS.some((s) => s.id === settings.claudeShell)) settings.claudeShell = settings.defaultShell;
  try { await document.fonts.load(`${settings.fontSize}px ${settings.fontFamily}`); } catch {}

  const ses = boot.session;
  if (settings.restoreSession && ses && Array.isArray(ses.tabs) && ses.tabs.length) {
    restoreFolderCount = countClaudeFolders(ses.tabs.map((t) => t.layout));
    for (const t of ses.tabs) newTab({}, t.layout, t.title, false);
    activateTab(tabs[Math.max(0, Math.min(ses.active | 0, tabs.length - 1))]);
  } else {
    newTab();
  }
})();
