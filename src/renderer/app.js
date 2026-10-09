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

function createPane(tab, shellId) {
  const id = ++paneSeq;
  const root = el('div', 'pane');
  const host = el('div', 'host');
  root.appendChild(host);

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
    term, fit, search, el: root, host,
    opened: false, spawned: false, exited: false, closed: false,
  };
  panes.set(id, pane);

  term.attachCustomKeyEventHandler((e) => onTermKey(e, pane));
  term.onData((d) => {
    if (pane.exited) { if (d === '\r') closePane(pane); return; }
    api.input(id, d);
  });
  term.onResize(({ cols, rows }) => api.resize(id, cols, rows));
  term.onTitleChange((t) => { pane.title = t; renderTabBar(); });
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
  const r = await api.spawn({ id: pane.id, shellId: pane.shellId, cols: pane.term.cols, rows: pane.term.rows });
  if (!r.ok) {
    pane.exited = true;
    pane.term.write(`\x1b[31mShell konnte nicht gestartet werden: ${r.error}\x1b[0m\r\n\x1b[90m[Enter schließt das Pane]\x1b[0m`);
    return;
  }
  pane.shellId = r.shell.id;
  pane.shellName = r.shell.name;
  renderTabBar();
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
  const fresh = createPane(tab, pane.shellId);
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
    if (!$('#shell-menu').hidden) { hideShellMenu(); return; }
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

function newTab(shellId = settings.defaultShell, layout = null, title = null, activate = true) {
  const tab = { id: ++tabSeq, root: null, activePane: null, zoomed: null, customTitle: title || null, view: el('div', 'tab-view') };
  tab.view.hidden = true;
  $('#workspace').appendChild(tab.view);
  tabs.push(tab);
  const build = (l) => (l && l.dir
    ? { type: 'split', dir: l.dir, ratio: l.ratio || 0.5, a: build(l.a), b: build(l.b) }
    : leaf(createPane(tab, (l && l.shell) || shellId).id));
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
  t = t.replace(/^Administrator:\s*/i, '').trim();
  if (/\.exe$/i.test(t) || /^[a-z]:\\/i.test(t)) t = t.split(/[\\/]/).pop().replace(/\.exe$/i, '');
  return t;
}
function tabLabel(tab) {
  if (tab.customTitle) return tab.customTitle;
  const p = panes.get(tab.activePane);
  if (!p) return 'Terminal';
  const t = cleanTitle(p.title);
  // shells that only report their own exe name get the friendly shell name instead
  return t && !/^(powershell|pwsh|cmd|bash|wsl)$/i.test(t) ? t : p.shellName;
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
    t.appendChild(label);
    const n = leaves(tab.root).length;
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
// shell picker
// =====================================================================
function showShellMenu() {
  const menu = $('#shell-menu');
  menu.replaceChildren();
  for (const s of SHELLS) {
    const b = el('button');
    b.innerHTML = `<span></span><span class="hint">${s.id === settings.defaultShell ? 'Standard' : ''}</span>`;
    b.firstChild.textContent = s.name;
    b.addEventListener('click', () => { hideShellMenu(); newTab(s.id); });
    menu.appendChild(b);
  }
  const r = $('#shell-pick').getBoundingClientRect();
  menu.style.left = `${Math.min(r.left, innerWidth - 200)}px`;
  menu.style.top = `${r.bottom + 6}px`;
  menu.hidden = false;
}
function hideShellMenu() { $('#shell-menu').hidden = true; }
document.addEventListener('mousedown', (e) => {
  if (!$('#shell-menu').hidden && !e.target.closest('#shell-menu, #shell-pick')) hideShellMenu();
});
$('#new-tab').addEventListener('click', () => newTab());
$('#shell-pick').addEventListener('click', () => ($('#shell-menu').hidden ? showShellMenu() : hideShellMenu()));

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
  const sel = $('#s-shell');
  sel.replaceChildren(...SHELLS.map((s) => { const o = el('option'); o.value = s.id; o.textContent = s.name; return o; }));
  sel.value = settings.defaultShell;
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

api.onData(({ id, data }) => { const p = panes.get(id); if (p) p.term.write(data); });
api.onExit(({ id, exitCode }) => {
  const p = panes.get(id);
  if (!p || p.closed) return;
  if (!exitCode) { closePane(p); return; }
  p.exited = true;
  p.term.write(`\r\n\x1b[90m[Prozess beendet mit Code ${exitCode} – Enter schließt das Pane]\x1b[0m`);
});

function serialize(node) {
  if (node.type === 'leaf') return { shell: panes.get(node.paneId)?.shellId };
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
  try { await document.fonts.load(`${settings.fontSize}px ${settings.fontFamily}`); } catch {}

  const ses = boot.session;
  if (settings.restoreSession && ses && Array.isArray(ses.tabs) && ses.tabs.length) {
    for (const t of ses.tabs) newTab(settings.defaultShell, t.layout, t.title, false);
    activateTab(tabs[Math.max(0, Math.min(ses.active | 0, tabs.length - 1))]);
  } else {
    newTab();
  }
})();
