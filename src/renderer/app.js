'use strict';
// `api` is exposed globally by preload.js
const $ = (s) => document.querySelector(s);
// texts live in ../i18n.js
let lang = 'en';
const t = (key, vars) => I18N.translate(lang, key, vars);
// macOS: Cmd takes the place of Ctrl, so Ctrl+C & co. stay free for the programs in the terminal
let mac = false;
const mod = (e) => (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey);
const kb = (keys) => (mac ? keys.replace(/Ctrl\+Shift\+/g, '⇧⌘').replace(/Ctrl\+(?!Tab)/g, '⌘').replace(/Shift\+/g, '⇧').replace(/Alt\+/g, '⌥⌘') : keys);
const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };

const THEMES = {
  nacht: {
    name: 'themeNacht',
    term: {
      background: '#0e1014', foreground: '#c9ced8',
      cursor: '#7aa2f7', cursorAccent: '#0e1014',
      selectionBackground: '#3a4a6b', selectionInactiveBackground: '#2a3242',
      black: '#1a1e25', red: '#f7768e', green: '#9ece6a', yellow: '#e0af68',
      blue: '#7aa2f7', magenta: '#bb9af7', cyan: '#7dcfff', white: '#c0c6d2',
      brightBlack: '#5c6475', brightRed: '#ff8fa3', brightGreen: '#b3e08a', brightYellow: '#f0c27f',
      brightBlue: '#94b6ff', brightMagenta: '#cdb2ff', brightCyan: '#9fdcff', brightWhite: '#e6e9ef',
    },
    search: {
      matchBackground: '#3b4261', matchBorder: '#3b4261', matchOverviewRuler: '#7aa2f7',
      activeMatchBackground: '#7aa2f755', activeMatchBorder: '#7aa2f7', activeMatchColorOverviewRuler: '#ff9e64',
    },
  },
  graphit: {
    name: 'themeGraphit',
    term: {
      background: '#161616', foreground: '#d4d4d4',
      cursor: '#e5b567', cursorAccent: '#161616',
      selectionBackground: '#44403a', selectionInactiveBackground: '#33312e',
      black: '#242424', red: '#e06c6c', green: '#a3be8c', yellow: '#e5b567',
      blue: '#8fb0d9', magenta: '#c49ac4', cyan: '#8cc4bc', white: '#c8c8c8',
      brightBlack: '#6e6e6e', brightRed: '#f08a8a', brightGreen: '#bcd4a6', brightYellow: '#f2cb8b',
      brightBlue: '#abc7e8', brightMagenta: '#d9b6d9', brightCyan: '#a8dbd3', brightWhite: '#f0f0f0',
    },
    search: {
      matchBackground: '#55503f', matchBorder: '#55503f', matchOverviewRuler: '#e5b567',
      activeMatchBackground: '#e5b56755', activeMatchBorder: '#e5b567', activeMatchColorOverviewRuler: '#e5b567',
    },
  },
  hell: {
    name: 'themeHell',
    term: {
      background: '#fbfbfa', foreground: '#2e3338',
      cursor: '#2f5fc4', cursorAccent: '#fbfbfa',
      selectionBackground: '#c6d6f5', selectionInactiveBackground: '#dfe5f0',
      black: '#2e3338', red: '#b3263c', green: '#2e7a32', yellow: '#8a6100',
      blue: '#2f5fc4', magenta: '#8240b8', cyan: '#0f7485', white: '#d8dadd',
      brightBlack: '#666d76', brightRed: '#cc3550', brightGreen: '#3a8f3f', brightYellow: '#a07300',
      brightBlue: '#4574d6', brightMagenta: '#9650cc', brightCyan: '#178a9e', brightWhite: '#ffffff',
    },
    search: {
      matchBackground: '#f3e3a6', matchBorder: '#d9c26a', matchOverviewRuler: '#2f5fc4',
      activeMatchBackground: '#f2c94c', activeMatchBorder: '#b8901a', activeMatchColorOverviewRuler: '#b3263c',
    },
  },
};
const theme = () => THEMES[settings.theme] || THEMES.nacht;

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
    theme: theme().term,
    allowProposedApi: true,
    rightClickSelectsWord: false,
    drawBoldTextInBrightColors: true,
    fastScrollModifier: 'alt',
    ...(mac ? {} : { windowsPty: { backend: 'conpty' } }),
    // OSC 8 links (text with a hidden target): same rule as visible links, and show where they lead
    linkHandler: {
      activate: (ev, uri) => { if (mod(ev)) api.openExternal(uri); },
      hover: (ev, uri) => { ev.target.closest('.host').title = uri; },
      leave: (ev) => { ev.target.closest('.host')?.removeAttribute('title'); },
    },
  };
}

const ICONS = {
  splitRight: '<svg viewBox="0 0 16 16"><rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M8 3v10"/></svg>',
  splitDown: '<svg viewBox="0 0 16 16"><rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 8h11"/></svg>',
  zoom: '<svg viewBox="0 0 16 16"><path d="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3"/></svg>',
  close: '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
};

const quotePath = (p) => (mac ? (/^[\w./-]+$/.test(p) ? p : `'${p.replace(/'/g, "'\\''")}'`) : /\s/.test(p) ? `"${p}"` : p);

function labelPaneButtons(head) {
  const titles = {
    splitRight: `${t('splitRight')} (${kb('Ctrl+Shift+D')})`, splitDown: `${t('splitDown')} (${kb('Ctrl+Shift+E')})`,
    zoom: `${t('maximize')} (${kb('Ctrl+Shift+Enter')})`, close: `${t('close')} (${kb('Ctrl+Shift+W')})`,
  };
  head.querySelectorAll('button').forEach((b) => { b.title = titles[b.dataset.a]; b.setAttribute('aria-label', b.title); });
}

// A folder reported by terminal output is untrusted: any printed text can contain the sequence. Merely
// checking a \\server\share path makes Windows log in to that server, so only local and WSL folders count.
const isLocalDir = (dir) => /^[a-z]:([\\/]|$)/i.test(dir) || /^\\\\wsl(\.localhost|\$)\\/i.test(dir) || /^\/(?!\/)/.test(dir);

// opts: { shellId, cwd, command, kind: 'shell' | 'claude', sessionId }
function createPane(tab, opts = {}) {
  const id = ++paneSeq;
  const shellId = opts.shellId || settings.defaultShell;
  const root = el('div', 'pane');
  const head = el('div', 'ph');
  head.innerHTML = `<span class="dot"></span><span class="pid"></span><span class="pt"></span><span class="pf"></span><span class="ptime"></span>
    <span class="pa">${['splitRight', 'splitDown', 'zoom', 'close'].map((a) => `<button data-a="${a}">${ICONS[a]}</button>`).join('')}</span>`;
  labelPaneButtons(head);
  const host = el('div', 'host');
  root.append(head, host);

  const term = new Terminal(termOptions());
  const fit = new FitAddon.FitAddon();
  const search = new SearchAddon.SearchAddon();
  term.loadAddon(fit);
  term.loadAddon(search);
  term.loadAddon(new WebLinksAddon.WebLinksAddon((ev, uri) => { if (mod(ev)) api.openExternal(uri); }));
  term.loadAddon(new Unicode11Addon.Unicode11Addon());
  term.unicode.activeVersion = '11';

  const pane = {
    id, tab, shellId, shellName: shellLabel(shellId), title: '',
    cwd: opts.cwd || null, command: opts.command || null, kind: opts.kind || 'shell',
    term, fit, search, el: root, head, host,
    sessionId: opts.sessionId || null,
    hooked: false, // Claude reports its state through hooks, so the output heuristic stays out of it
    opened: false, spawned: false, exited: false, closed: false, touched: false,
    status: 'idle', lastIn: 0, lastOutput: 0, lastResize: 0, lastActive: 0, workStart: 0, spawnedAt: 0, lastNotify: 0,
    // mt: started by another pane (parentId), optional name, Ollama model of an agent pane
    name: opts.name || '', parentId: opts.parentId || 0, mtNotify: opts.notify !== false, agent: opts.agent || '',
    team: opts.team || null, role: opts.role || '', // team tab, see team.js
    turn: 0, // counts working phases, so `mt send --wait` knows its own turn is over
  };
  panes.set(id, pane);
  updateHeader(pane);

  head.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-a]');
    if (!b) return;
    if (b.dataset.a === 'zoom') { focusPane(pane); toggleZoom(); } else runAction(b.dataset.a, pane);
  });
  head.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) { focusPane(pane); toggleZoom(); } });
  head.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.target.closest('button')) startPaneDrag(e, pane); });

  term.attachCustomKeyEventHandler((e) => onTermKey(e, pane));
  term.onData((d) => {
    if (pane.exited) { if (d === '\r') closePane(pane); return; }
    pane.lastIn = pane.humanIn = Date.now(); // humanIn: someone types here, so mt doesn't type into their draft
    if (d === '\r' && pane.role === 'chief') pane.team.messages = 0; // you spoke to the team, it may go on
    api.input(id, d);
  });
  term.onResize(({ cols, rows }) => { pane.lastResize = Date.now(); api.resize(id, cols, rows); });
  term.onTitleChange((title) => { pane.title = title; updateHeader(pane); renderTabBar(); });
  // Claude Code (and other tools) signal "I need you" via bell or OSC 9 / 777 notifications
  term.onBell(() => { if (!pane.hooked) needsYou(pane, 'bell'); });
  // OSC 9;9 = the shell reports its folder; other "9;4;…" etc. are ConEmu progress/subcommands.
  // Plain OSC 9 = iTerm2-style message, a call for attention.
  term.parser.registerOscHandler(9, (d) => {
    const cwd = d.match(/^9;"?(.+?)"?$/);
    if (cwd) {
      if (isLocalDir(cwd[1])) pane.cwd = cwd[1];
      // only the shell itself reports this: it is back at its prompt, so Claude is gone, even after a crash
      if (isAgent(pane)) claudeEnded(pane);
      updateHeader(pane);
      renderSidebar();
      return true;
    }
    if (!/^\d+;/.test(d) && !pane.hooked) needsYou(pane, 'bell', d);
    return true;
  });
  // OSC 777 = "notify;<title>;<body>"
  term.parser.registerOscHandler(777, (d) => {
    const [kind, title, ...body] = d.split(';');
    if (kind === 'notify' && !pane.hooked) needsYou(pane, 'bell', body.join(';') || title);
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
    if (paths.length) { term.paste(paths.map(quotePath).join(' ')); term.focus(); }
  });

  // Fit (and open/spawn lazily) whenever the pane's box changes. This also covers
  // tab switches, window resizes, divider drags and zooming.
  pane.ro = new ResizeObserver(() => scheduleFit(pane));
  pane.ro.observe(host);
  scheduleFit(pane); // an occluded window renders no frames, so the observer alone may never fire
  // panes started through mt must run even in a tab you don't look at; they get resized once visible
  if (opts.eager) spawnPty(pane);
  return pane;
}

const fitQueue = new Set();
function scheduleFit(pane) {
  if (!fitQueue.size) {
    const flush = () => { const q = [...fitQueue]; fitQueue.clear(); q.forEach(fitPane); };
    requestAnimationFrame(flush);
    setTimeout(flush, 250); // no frames while the window is occluded
  }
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
    pane.term.write(`\x1b[31m${t('shellFailed', { error: r.error })}\x1b[0m\r\n\x1b[90m${t('enterCloses')}\x1b[0m`);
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
const MIN_WORK_MS = 3000;     // only report "done" after real work, not after a prompt redraw
// Stop doesn't fire when you interrupt Claude, so after Esc / Ctrl+C silence means the turn is over
const INTERRUPT_SILENCE_MS = 3000;

function noteOutput(p) {
  const now = Date.now();
  p.lastOutput = now;
  if (p.hooked) return;
  // ignore output that is just the echo of typing, a resize redraw or shell startup
  if (now - p.lastIn < 400 || now - p.lastResize < 800 || !p.spawnedAt || now - p.spawnedAt < 1500) return;
  if (p.status !== 'working') { p.workStart = now; setStatus(p, 'working'); }
  p.lastActive = now;
}

// Codex reports every approval, also those its own automatic review answers within seconds. Only the screen tells
// them apart, so look there before anyone is alerted. If neither shows up, better one alert too many.
const CODEX_ASKS_RE = /Would you like to (run|grant|make|send)\b|Do you want to approve\b|Approve app tool call\?/i;
const CODEX_REVIEWS_RE = /Reviewing (\d+ )?approval request/i;
const needsApproval = (p) => p.status === 'waiting' || !!p.asking;
async function codexApproval(p, message) {
  const mine = p.asking = {}; // while this is set nobody but you may type into the pane
  const start = Date.now();
  let reviewed = 0;
  while (!p.closed && !p.exited && p.asking === mine) {
    // only what is visible: an old dialog in the scrollback must not count
    const b = p.term.buffer.active;
    const screen = Array.from({ length: p.term.rows }, (_, i) => b.getLine(b.baseY + i)?.translateToString(true) || '').join(' ').replace(/\s+/g, ' ');
    const now = Date.now();
    if (CODEX_ASKS_RE.test(screen)) { p.asking = null; needsYou(p, 'bell', message); return; }
    if (CODEX_REVIEWS_RE.test(screen)) {
      reviewed = now;
      if (p.status !== 'working') setStatus(p, 'working');
    } else if (reviewed ? now - reviewed > 1500 : now - start > 5000) {
      p.asking = null;
      if (!reviewed && !(p.lastTool > start)) needsYou(p, 'bell', message);
      return;
    }
    await sleep(200);
  }
}

const isWatched = (p) => document.hasFocus() && p.tab === activeTab && p.tab.activePane === p.id;

function needsYou(p, reason, message) {
  if (p.closed) return;
  if (reason === 'done') settleTask(p);
  notifyParent(p, reason, message);
  // A waiting Claude stays marked even in the pane you look at: it can't go on without an answer.
  if (p.hooked && reason === 'bell') setStatus(p, 'waiting');
  else if (isWatched(p)) { setStatus(p, 'idle'); return; }
  else setStatus(p, 'attention');
  if (document.hasFocus()) return;
  api.flash(true);
  const now = Date.now();
  if (!settings.notify || now - p.lastNotify < 10000) return;
  p.lastNotify = now;
  // title says which session and why, body where it lives (+ the tool's own message, e.g. Claude's permission prompt)
  const who = isAgent(p) ? `${agentName(p)} · ${sessionName(p)}` : paneLabel(p);
  const title = t(reason === 'bell' ? 'notifyNeeds' : 'notifyDone', { who });
  const task = isAgent(p) && paneLabel(p) !== agentName(p) ? paneLabel(p) : '';
  const where = `${t('notifyTab', { tab: tabLabel(p.tab) })}${p.cwd ? ' · ' + p.cwd : ''}`;
  const body = [message && message.trim(), task, where].filter(Boolean).join('\n');
  api.notify(p.id, title, body);
}
api.onNotifyClick((id) => {
  const p = panes.get(id);
  if (p && !p.closed) goToPane(p);
});

function claudeEnded(p) {
  Object.assign(p, { hooked: false, kind: 'shell', sessionId: null, agent: '', asking: null });
  setStatus(p, 'idle');
  renderTabBar();
}

api.onClaudeHook(({ id, agent, event, sessionId, cwd, message, type, reason, tool }) => {
  const p = panes.get(id);
  if (!p || p.closed) return;
  if (event === 'SessionEnd') {
    if (reason !== 'clear' && reason !== 'resume') claudeEnded(p); // otherwise a new SessionStart follows
    return;
  }
  // until now "working" was only guessed from the output, and with hooks nothing would ever take it back
  if (event === 'SessionStart' && !p.hooked && p.status === 'working') setStatus(p, 'idle');
  // also covers a `claude` typed into a plain shell pane, or hooks switched on mid-session
  Object.assign(p, { hooked: true, kind: agent === 'codex' ? 'codex' : 'claude', sessionId: sessionId || p.sessionId });
  if (cwd) p.cwd = cwd;
  const now = Date.now();
  if (event === 'UserPromptSubmit' || event === 'Stop') p.asking = null;
  switch (event) {
    case 'UserPromptSubmit': p.workStart = now; p.lastOutput = now; p.interrupted = false; setStatus(p, 'working'); break;
    case 'PostToolUse':
      p.lastOutput = p.lastTool = now;
      if (p.status !== 'working') { p.workStart = p.workStart || now; setStatus(p, 'working'); }
      break;
    case 'PermissionRequest': {
      const what = tool ? t('approvalFor', { tool }) : message;
      if (agent === 'codex') codexApproval(p, what); else needsYou(p, 'bell', what);
      break;
    }
    case 'Notification':
      // idle_prompt only says Claude has been waiting for your next prompt for a while
      if (type !== 'idle_prompt' && !/waiting for your input/i.test(message || '')) needsYou(p, 'bell', message);
      break;
    case 'Stop':
    case 'StopFailure':
      needsYou(p, 'done', event === 'StopFailure' ? t('stoppedWithError') : message);
      break;
  }
  updateHeader(p);
  renderTabBar();
});

function setStatus(p, status) {
  if (p.status === status) return;
  if (status === 'working') p.turn++;
  p.status = status;
  p.el.dataset.status = status;
  updateHeader(p);
  renderTabBar();
  checkWaiters();
}

setInterval(() => {
  const now = Date.now();
  for (const p of panes.values()) {
    if (p.status !== 'working') continue;
    if (p.hooked) {
      if (p.interrupted && now - p.lastOutput > INTERRUPT_SILENCE_MS) setStatus(p, 'idle'); else updateHeader(p);
    } else if (now - p.lastActive > IDLE_AFTER_MS) {
      if (p.lastActive - p.workStart >= MIN_WORK_MS) needsYou(p, 'done'); else setStatus(p, 'idle');
    } else updateHeader(p);
  }
  if ([...panes.values()].some((p) => p.status === 'working')) renderSidebar();
}, 500);

window.addEventListener('focus', () => {
  api.flash(false);
  const p = activePane();
  if (p && p.status === 'attention') setStatus(p, 'idle');
});

function paneLabel(p) {
  if (p.name) return p.name;
  const title = cleanTitle(p.title);
  if (title && !/^(powershell|pwsh|cmd|bash|zsh|fish|wsl|claude|codex)$/i.test(title)) return title;
  return isAgent(p) ? agentName(p) : p.shellName;
}
// the home folder shows as "~" instead of the user name, which says nothing about the pane
let homeDir = '';
const trimDir = (dir) => dir.replace(/[\\/]+$/, '').toLowerCase();
const folderName = (dir) => {
  if (!dir) return '';
  if (homeDir && trimDir(dir) === trimDir(homeDir)) return '~';
  return dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || dir;
};
// a worker's folder is just called "claude" or "codex", so team panes show the project
const sessionName = (p) => (p.team ? `${folderName(p.team.dir)} · ${p.name}` : folderName(p.cwd) || paneLabel(p));
const fmtDur = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function updateHeader(p) {
  const h = p.head;
  // the number is what `mt` uses; "↳ #3" = started by pane 3
  const pid = h.querySelector('.pid');
  const parent = p.parentId && panes.get(p.parentId);
  pid.textContent = `#${p.id}${parent ? ` ↳ #${p.parentId}` : ''}`;
  pid.title = `${t('pane', { id: p.id })}${parent ? t('startedBy', { id: p.parentId, name: paneLabel(parent) }) : ''}${p.agent ? ` · Ollama: ${p.agent}` : ''}`;
  h.querySelector('.pt').textContent = paneLabel(p);
  const pf = h.querySelector('.pf');
  pf.textContent = folderName(p.cwd);
  pf.title = p.cwd || '';
  h.querySelector('.ptime').textContent = statusText(p);
}
const STATUS_KEY = { working: 'working', idle: 'idle', attention: 'done', waiting: 'waiting', exited: 'exited' };
const statusName = (status) => t(STATUS_KEY[status]);
const statusText = (p) => (p.status === 'working' ? fmtDur(Date.now() - p.workStart) : p.status === 'idle' ? '' : statusName(p.status));

function destroyPane(pane) {
  pane.closed = true;
  fitQueue.delete(pane);
  pane.ro.disconnect();
  api.kill(pane.id);
  try { pane.term.dispose(); } catch {}
  pane.el.remove();
  panes.delete(pane.id);
  if (searchPane === pane) closeSearch(false);
  checkWaiters();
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
  const fresh = createPane(tab, { shellId: isAgent(pane) ? settings.defaultShell : pane.shellId, cwd: pane.cwd });
  const node = found.node;
  delete node.paneId;
  Object.assign(node, { type: 'split', dir, ratio: 0.5, a: leaf(pane.id), b: leaf(fresh.id) });
  tab.zoomed = null;
  renderTab(tab);
  focusPane(fresh);
}

// Takes the pane out of its tab's layout; closes the tab if it was the last one in there.
// Returns the tab if it still exists.
function detachPane(pane) {
  const tab = pane.tab;
  const found = findNode(tab.root, pane.id);
  if (!found || !found.parent) { removeTab(tab); return null; }
  const { node, parent } = found;
  const sibling = parent.a === node ? parent.b : parent.a;
  for (const k of Object.keys(parent)) delete parent[k];
  Object.assign(parent, sibling);
  if (tab.zoomed === pane.id) tab.zoomed = null;
  if (tab.activePane === pane.id) tab.activePane = leaves(parent)[0].id;
  renderTab(tab);
  return tab;
}

function closePane(pane) {
  if (!pane || pane.closed) return;
  destroyPane(pane);
  const tab = detachPane(pane);
  if (tab) focusPane(panes.get(tab.activePane), tab === activeTab);
}

const isLiveClaude = (p) => isAgent(p) && !p.exited;
function closeWarning(list) {
  const live = list.filter(isLiveClaude);
  if (!settings.confirmClose || !live.length) return null;
  const busy = live.filter((p) => p.status === 'working' || p.status === 'waiting').length;
  const one = live.length === 1;
  const what = one ? t('endsOne', { folder: folderName(live[0].cwd) }) : t('endsMany', { n: live.length });
  if (!busy) return what;
  return `${what} ${one ? t('endsOneBusy') : busy === 1 ? t('endsManyBusyOne') : t('endsManyBusy', { n: busy })}`;
}
async function requestClosePane(pane) {
  if (!pane) return;
  const text = closeWarning([pane]);
  if (!text || await confirmDialog(t('closePaneQ'), text, t('closePane'))) closePane(pane);
}
async function requestCloseTab(tab) {
  const text = closeWarning(leaves(tab.root));
  if (!text || await confirmDialog(t('closeTabQ'), text, t('closeTab'))) closeTab(tab);
}

// Puts a detached pane next to `target` (side: left/right/top/bottom)
function attachPane(pane, tab, target, side) {
  pane.tab = tab;
  const dir = side === 'left' || side === 'right' ? 'row' : 'col';
  const first = side === 'left' || side === 'top';
  const node = target ? findNode(tab.root, target.id).node : null;
  const me = leaf(pane.id);
  if (node) {
    const other = leaf(target.id);
    delete node.paneId;
    Object.assign(node, { type: 'split', dir, ratio: 0.5, a: first ? me : other, b: first ? other : me });
  } else {
    tab.root = { type: 'split', dir: 'row', ratio: 0.5, a: tab.root, b: me };
  }
  tab.zoomed = null;
  renderTab(tab);
  goToPane(pane);
}

function movePane(pane, drop) {
  if (searchPane === pane) closeSearch(false);
  detachPane(pane);
  if (drop.newTab) {
    const tab = makeTab();
    tab.root = leaf(pane.id);
    tab.activePane = pane.id;
    pane.tab = tab;
    renderTab(tab);
    goToPane(pane);
  } else {
    attachPane(pane, drop.tab, drop.target, drop.side);
  }
}

// Where a pane dragged to (x, y) would land, plus the rectangle to highlight
function dropTarget(x, y, pane) {
  const under = document.elementFromPoint(x, y);
  if (!under) return null;
  const tabEl = under.closest('.tab');
  if (tabEl) {
    const tab = tabs[[...$('#tabs').children].indexOf(tabEl)];
    return tab && tab !== pane.tab ? { tab, rect: tabEl.getBoundingClientRect() } : null;
  }
  if (under.closest('.titlebar')) {
    const alone = leaves(pane.tab.root).length < 2;
    return alone ? null : { newTab: true, rect: $('.titlebar').getBoundingClientRect() };
  }
  const paneEl = under.closest('.pane');
  if (!paneEl || paneEl === pane.el) return null;
  const target = [...panes.values()].find((p) => p.el === paneEl);
  const r = paneEl.getBoundingClientRect();
  const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
  const side = Math.min(fx, 1 - fx) < Math.min(fy, 1 - fy) ? (fx < 0.5 ? 'left' : 'right') : (fy < 0.5 ? 'top' : 'bottom');
  const half = {
    left: { left: r.left, top: r.top, width: r.width / 2, height: r.height },
    right: { left: r.left + r.width / 2, top: r.top, width: r.width / 2, height: r.height },
    top: { left: r.left, top: r.top, width: r.width, height: r.height / 2 },
    bottom: { left: r.left, top: r.top + r.height / 2, width: r.width, height: r.height / 2 },
  }[side];
  return { tab: target.tab, target, side, rect: half };
}

function startPaneDrag(e, pane) {
  const hint = $('#drop-hint');
  const x0 = e.clientX, y0 = e.clientY;
  let dragging = false, drop = null;
  const move = (ev) => {
    if (!dragging) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      dragging = true;
      document.body.classList.add('dragging-pane');
    }
    drop = dropTarget(ev.clientX, ev.clientY, pane);
    hint.hidden = !drop;
    if (drop) for (const k of ['left', 'top', 'width', 'height']) hint.style[k] = `${drop.rect[k]}px`;
  };
  const up = () => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
    document.body.classList.remove('dragging-pane');
    hint.hidden = true;
    if (drop) movePane(pane, drop); else if (dragging) pane.term.focus();
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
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
  toast(t('copied'));
  return true;
}
async function pasteInto(pane) {
  const text = await api.clipRead();
  if (text && !pane.exited) pane.term.paste(text); // handles bracketed paste + line endings
  // No text, but a screenshot: Claude fetches the image from the clipboard itself once it gets its
  // paste key (Alt+V on Windows). Everything else gets the plain Ctrl+V back.
  // (On macOS that key is Ctrl+V, which already reaches every program directly.)
  else if (!pane.exited && await api.clipHasImage() && (!mac || pane.kind === 'claude')) api.input(pane.id, pane.kind === 'claude' && !mac ? '\x1bv' : '\x16');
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
    case 'close': requestClosePane(pane); break;
  }
}

// =====================================================================
// keyboard
// =====================================================================
function onTermKey(e, pane) {
  if (e.type !== 'keydown') return true;
  pane.touched = true; // only real typing counts — xterm also sends automatic replies via onData
  const k = e.key.toLowerCase();
  const ctrl = mod(e) && !e.altKey;

  if (mac && ctrl && !e.shiftKey && k === 'c') { e.preventDefault(); copySelection(pane); return false; }
  if (mac && ctrl && !e.shiftKey && k === 'a') { e.preventDefault(); pane.term.selectAll(); return false; }
  // Ctrl+C copies only when something is selected — otherwise it stays SIGINT.
  if (ctrl && !e.shiftKey && k === 'c' && pane.term.hasSelection()) { e.preventDefault(); copySelection(pane); return false; }
  if ((ctrl && e.shiftKey && k === 'c') || (ctrl && k === 'insert')) { e.preventDefault(); copySelection(pane); return false; }
  // preventDefault stops the browser's own paste event, otherwise xterm pastes a second time
  if ((ctrl && k === 'v') || (e.shiftKey && k === 'insert')) { e.preventDefault(); pasteInto(pane); return false; }
  // Terminals can't tell Shift+Enter from Enter, so Claude gets its other newline key (Alt+Enter)
  if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey && pane.kind === 'claude') { e.preventDefault(); api.input(pane.id, '\x1b\r'); return false; }
  // answering Claude's question: it is working again, whatever the next hook says
  const interrupt = pane.hooked && (e.key === 'Escape' || (e.ctrlKey && k === 'c'));
  if (interrupt) pane.interrupted = true;
  if (pane.status === 'waiting' && (interrupt || e.key === 'Enter' || /^[0-9]$/.test(e.key))) { pane.lastOutput = Date.now(); setStatus(pane, 'working'); }

  if (handleShortcut(e)) { e.preventDefault(); e.stopPropagation(); return false; }
  return true;
}

function handleShortcut(e) {
  const k = e.key.toLowerCase();
  const ctrl = mod(e), shift = e.shiftKey, alt = e.altKey;

  // the usual Mac keys work as well, and Cmd+W must close the pane, not the window
  if (mac && ctrl && !shift && !alt) {
    const plain = { t: () => newTab(), w: () => requestClosePane(activePane()), n: () => addClaudeSession(), f: openSearch, k: () => activePane()?.term.clear() }[k];
    if (plain) { plain(); return true; }
  }
  if (mac && e.ctrlKey && !e.metaKey && !alt && k === 'tab') { cycleTab(shift ? -1 : 1); return true; }

  if (ctrl && shift && !alt) {
    switch (k) {
      case 't': newTab(); return true;
      case 'w': requestClosePane(activePane()); return true;
      case 'd': splitPane(activePane(), 'row'); return true;
      case 'e': splitPane(activePane(), 'col'); return true;
      case 'f': openSearch(); return true;
      case 'k': activePane()?.term.clear(); return true;
      case 'a': activePane()?.term.selectAll(); return true;
      case 'enter': toggleZoom(); return true;
      case 'tab': cycleTab(-1); return true;
      case 'n': addClaudeSession(); return true;
      case 'g': if (activeTab) regrid(activeTab); return true;
      case 'p': openPalette(); return true;
      case 'b': toggleSidebar(); return true;
      case 'u': jumpToAttention(); return true;
    }
  }
  if (ctrl && !shift && !alt) {
    if (k === 'tab') { cycleTab(1); return true; }
    if (/^Digit[1-9]$/.test(e.code)) { const tab = tabs[Math.min(+e.code.slice(5), tabs.length) - 1]; if (tab) activateTab(tab); return true; }
    if (k === '+' || k === '=' || e.code === 'NumpadAdd') { setFontSize(settings.fontSize + 1); return true; }
    if (k === '-' || e.code === 'NumpadSubtract') { setFontSize(settings.fontSize - 1); return true; }
    if (e.code === 'Digit0' || e.code === 'Numpad0') { setFontSize(14); return true; }
    if (k === ',') { openSettings(); return true; }
  }
  if (alt && ctrl === mac && !shift) { // Option+arrow alone moves by words on macOS
    const dir = { arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down' }[k];
    if (dir) { focusDirection(dir); return true; }
  }
  return false;
}

// Shortcuts when focus is outside a terminal (tab bar, empty area, ...)
document.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('.xterm')) return; // handled by onTermKey
  if ($('#confirm').open) return; // the dialog handles its own keys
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
  toast(t('fontSizeNow', { size: settings.fontSize }));
}

// =====================================================================
// tabs
// =====================================================================
function shellLabel(id) { return (SHELLS.find((s) => s.id === id) || SHELLS[0] || { name: 'Shell' }).name; }

function makeTab(title = null) {
  const tab = { id: ++tabSeq, root: null, activePane: null, zoomed: null, customTitle: title, view: el('div', 'tab-view') };
  tab.view.hidden = true;
  $('#workspace').appendChild(tab.view);
  tabs.push(tab);
  return tab;
}

function newTab(opts = {}, layout = null, title = null, activate = true) {
  const tab = makeTab(title || null);
  const build = (l) => (l && l.dir
    ? { type: 'split', dir: l.dir, ratio: l.ratio || 0.5, a: build(l.a), b: build(l.b) }
    : leaf(createPane(tab, l ? l.opts || restoreOpts(l) : opts).id));
  tab.root = build(layout);
  tab.activePane = leaves(tab.root)[0].id;
  renderTab(tab);
  if (activate) activateTab(tab); else renderTabBar();
  return tab;
}

function activateTab(tab) {
  activeTab = tab;
  for (const other of tabs) other.view.hidden = other !== tab;
  renderTabBar();
  $('#tabs .tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
  if (!tabs.length) { closeConfirmed = true; window.close(); return; }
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

function cleanTitle(raw) {
  if (!raw) return '';
  // drop "Administrator:" and leading status glyphs like Claude's ✳ / spinner — the dot shows status
  let s = raw.replace(/^Administrator:\s*/i, '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
  if (/\.exe$/i.test(s) || /^[a-z]:\\/i.test(s)) s = s.split(/[\\/]/).pop().replace(/\.exe$/i, '');
  return s;
}
function tabLabel(tab) {
  if (tab.customTitle) return tab.customTitle;
  const all = leaves(tab.root);
  if (all.filter(isAgent).length > 1) return 'Claude';
  const p = panes.get(tab.activePane);
  return p ? paneLabel(p) : 'Terminal';
}
function updateWindowTitle() { if (activeTab) api.setTitle(`${tabLabel(activeTab)} — MultiTerm`); }

let renaming = null, draggedTab = null;
function renderTabBar() {
  renderSidebar();
  if (renaming) return;
  const bar = $('#tabs');
  const scrolled = bar.scrollLeft; // emptying the bar would reset it
  bar.replaceChildren();
  for (const tab of tabs) {
    const item = el('div', 'tab' + (tab === activeTab ? ' active' : '') + (tab === draggedTab ? ' dragging' : ''));
    item.setAttribute('role', 'tab');
    item.setAttribute('aria-selected', tab === activeTab);
    item.tabIndex = 0;
    const label = el('span', 'label');
    label.textContent = tabLabel(tab);
    item.title = `${label.textContent}\n${t('tabHint')}`;
    const all = leaves(tab.root);
    const state = ['waiting', 'attention', 'working'].find((st) => all.some((p) => p.status === st)) || '';
    if (state) item.appendChild(el('span', `tdot ${state}`));
    item.appendChild(label);
    const n = all.length;
    if (n > 1) { const c = el('span', 'count'); c.textContent = tab.zoomed ? `${n} ⤢` : n; item.appendChild(c); }
    const x = el('button', 'close');
    x.innerHTML = '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
    x.title = t('closeTab');
    x.setAttribute('aria-label', t('closeTabNamed', { name: label.textContent }));
    x.tabIndex = -1;
    x.addEventListener('mousedown', (e) => e.stopPropagation());
    x.addEventListener('click', () => requestCloseTab(tab));
    item.appendChild(x);
    item.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('input')) return;
      if (tab !== activeTab) activateTab(tab);
      startTabDrag(e, tab);
    });
    item.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === item) { e.stopPropagation(); activateTab(tab); } });
    item.addEventListener('auxclick', (e) => { if (e.button === 1) requestCloseTab(tab); });
    item.addEventListener('dblclick', () => startRename(tab, item, label));
    bar.appendChild(item);
  }
  bar.scrollLeft = scrolled;
  if (activeTab) updateWindowTitle();
}
$('#tabs').addEventListener('wheel', (e) => { e.currentTarget.scrollLeft += e.deltaY || e.deltaX; }, { passive: true });

function startTabDrag(e, tab) {
  const x0 = e.clientX;
  const move = (ev) => {
    if (!draggedTab) {
      if (Math.abs(ev.clientX - x0) < 6) return;
      draggedTab = tab;
      renderTabBar();
    }
    const from = tabs.indexOf(tab);
    const others = [...$('#tabs').children].filter((_, i) => i !== from);
    const to = others.filter((other) => { const r = other.getBoundingClientRect(); return r.left + r.width / 2 < ev.clientX; }).length;
    if (to !== from) { tabs.splice(from, 1); tabs.splice(to, 0, tab); renderTabBar(); }
  };
  const up = () => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
    if (draggedTab) { draggedTab = null; renderTabBar(); activePane()?.term.focus(); }
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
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
  label: s.name, hint: s.id === settings.defaultShell ? t('default') : '', onClick: () => newTab({ shellId: s.id }),
}));

const claudeItems = () => {
  const items = [
    { label: t('newSessionIn'), hint: kb('Ctrl+Shift+N'), onClick: () => addClaudeSession() },
    { label: t('ollamaIn'), hint: settings.ollamaModel || t('noModel'), title: t('ollamaHint'), onClick: () => addClaudeSession(null, false, true) },
    { label: t('teamIn'), hint: 'Claude + Codex', title: t('teamHint'), onClick: () => startTeam() },
    { label: t('arrangeGrid'), hint: kb('Ctrl+Shift+G'), onClick: () => activeTab && regrid(activeTab) },
  ];
  const recent = (settings.recentFolders || []).slice(0, 8);
  if (recent.length) {
    items.push('sep', { header: t('recent') });
    for (const dir of recent) {
      items.push({
        label: folderName(dir), title: dir, onClick: () => addClaudeSession(dir),
        extra: { label: t('resume'), title: t('resumeHint'), onClick: () => addClaudeSession(dir, true) },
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
function rememberFolder(cwd) {
  settings.recentFolders = [cwd, ...(settings.recentFolders || []).filter((d) => d.toLowerCase() !== cwd.toLowerCase())].slice(0, 12);
  saveSettings();
}
async function addClaudeSession(cwd, resume = false, ollama = false) {
  const model = settings.ollamaModel;
  if (ollama && !validModel(model)) { toast(t('noValidModel')); return; }
  if (!cwd) {
    cwd = await api.pickFolder((settings.recentFolders || [])[0]);
    if (!cwd) return;
  }
  rememberFolder(cwd);
  if (ollama) await refreshAgentCfg();
  const command = ollama ? agentCommand(model, settings.claudeShell) : resume ? 'claude --continue' : 'claude';
  const opts = { shellId: settings.claudeShell, cwd, command, kind: 'claude', agent: ollama ? model : '' };

  const tab = activeTab;
  if (!tab || leaves(tab.root).some((p) => p.team)) { newTab(opts); return; } // a team keeps its layout
  const current = leaves(tab.root);
  const fresh = createPane(tab, opts);
  if (current.length === 1 && !isAgent(current[0]) && !current[0].touched) {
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
  const opts = { decorations: theme().search, incremental };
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
// index.html carries the keys: data-i18n (text), -title, -placeholder, -label; data-keys adds the shortcut
function applyLanguage() {
  lang = I18N.resolve(settings.language, systemLang);
  document.documentElement.lang = lang;
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of document.querySelectorAll('[data-i18n-title]')) {
    node.title = t(node.dataset.i18nTitle) + (node.dataset.keys ? ` (${kb(node.dataset.keys)})` : '');
    node.setAttribute('aria-label', node.title);
  }
  for (const node of document.querySelectorAll('[data-i18n-placeholder]')) node.placeholder = t(node.dataset.i18nPlaceholder);
  for (const node of document.querySelectorAll('[data-i18n-label]')) node.setAttribute('aria-label', t(node.dataset.i18nLabel));
  for (const dt of document.querySelectorAll('.keys dt')) {
    dt.dataset.keys ??= dt.textContent;
    dt.textContent = kb(dt.dataset.i18n ? t(dt.dataset.i18n) : dt.dataset.keys);
  }
  if (mac) $('#key-copy').textContent = t('copy'); // Ctrl+C always interrupts there
  for (const p of panes.values()) { labelPaneButtons(p.head); updateHeader(p); }
  renderTabBar();
}

function applySettings() {
  document.documentElement.dataset.theme = THEMES[settings.theme] ? settings.theme : 'nacht';
  const css = getComputedStyle(document.documentElement);
  const token = (name) => css.getPropertyValue(name).trim();
  api.setChrome({ color: token('--chrome'), symbolColor: token('--muted'), background: token('--bg') });
  for (const p of panes.values()) {
    const o = p.term.options;
    o.fontFamily = settings.fontFamily;
    o.fontSize = settings.fontSize;
    o.lineHeight = settings.lineHeight;
    o.cursorStyle = settings.cursorStyle;
    o.theme = theme().term;
    scheduleFit(p);
  }
  renderSidebar();
}
const saveSettings = () => api.saveSettings(settings);

async function refreshHooksSetting() {
  const b = $('#s-hooks');
  const state = await api.claudeHooksGet();
  b.dataset.on = state.on ? '1' : '';
  b.textContent = t(state.on ? 'disable' : 'enable');
  b.disabled = !state.ok || (!state.on && !state.node); // switching off always works
  $('#s-hooks-state').textContent = !state.ok ? t('hooksUnreadable', { error: state.error })
    : t(!state.node ? 'hooksNoNode' : state.on ? 'hooksOn' : 'hooksOff');
}

function openSettings() {
  refreshHooksSetting();
  $('#s-theme').replaceChildren(...Object.entries(THEMES).map(([id, th]) => { const o = el('option'); o.value = id; o.textContent = t(th.name); return o; }));
  $('#s-theme').value = settings.theme;
  $('#s-lang').replaceChildren(...[['auto', t('languageAuto')], ...Object.entries(I18N.LANGUAGES)].map(([id, name]) => { const o = el('option'); o.value = id; o.textContent = name; return o; }));
  $('#s-lang').value = I18N.LANGUAGES[settings.language] ? settings.language : 'auto';
  $('#s-confirm').checked = settings.confirmClose;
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
  $('#s-ollama').value = settings.ollamaModel || '';
  $('#s-agentnotes').checked = settings.agentNotes !== false;
  $('#settings').hidden = false;
  $('#s-theme').focus();
}
function closeSettings() { $('#settings').hidden = true; activePane()?.term.focus(); }

const bindSetting = (sel, key, read = (e) => e.value) =>
  $(sel).addEventListener('change', (ev) => { settings[key] = read(ev.target); applySettings(); saveSettings(); });
bindSetting('#s-shell', 'defaultShell');
bindSetting('#s-cshell', 'claudeShell');
bindSetting('#s-notify', 'notify', (e) => e.checked);
bindSetting('#s-font', 'fontFamily', (e) => e.value.trim() || (mac ? 'Menlo, monospace' : "'Cascadia Mono', Consolas, monospace"));
bindSetting('#s-size', 'fontSize', (e) => Math.max(8, Math.min(32, +e.value || 14)));
bindSetting('#s-cursor', 'cursorStyle');
bindSetting('#s-rclick', 'rightClick');
bindSetting('#s-cos', 'copyOnSelect', (e) => e.checked);
bindSetting('#s-restore', 'restoreSession', (e) => e.checked);
bindSetting('#s-theme', 'theme');
$('#s-lang').addEventListener('change', (e) => {
  settings.language = e.target.value;
  saveSettings();
  applyLanguage();
  openSettings(); // the lists in here are filled when it opens
  $('#s-lang').focus();
});
bindSetting('#s-confirm', 'confirmClose', (e) => e.checked);
bindSetting('#s-agentnotes', 'agentNotes', (e) => e.checked);
$('#s-ollama').addEventListener('change', (ev) => {
  const m = ev.target.value.trim();
  if (m && !validModel(m)) { toast(t('badModelInput')); ev.target.value = settings.ollamaModel || ''; return; }
  settings.ollamaModel = m;
  saveSettings();
});
$('#s-hooks').addEventListener('click', async (e) => {
  const r = await api.claudeHooksSet(!e.target.dataset.on);
  if (!r.ok) toast(t('notSaved', { error: r.error }));
  refreshHooksSetting();
  refreshAgentCfg();
});
$('#open-settings').addEventListener('click', openSettings);
$('#settings').addEventListener('mousedown', (e) => { if (e.target.id === 'settings' || e.target.closest('[data-close]')) closeSettings(); });

// =====================================================================
// misc
// =====================================================================
let toastTimer;
function toast(msg) {
  const box = $('#toast');
  box.textContent = msg;
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), Math.max(1100, msg.length * 60)); // long enough to read
}
api.onToast(toast);

// =====================================================================
// session overview
// =====================================================================
const orderedPanes = () => tabs.flatMap((tab) => leaves(tab.root));
const claudePanes = () => orderedPanes().filter(isAgent);

function goToPane(p) {
  const tab = p.tab;
  tab.activePane = p.id; // before activateTab: it focuses the tab's active pane
  if (tab.zoomed && tab.zoomed !== p.id) { tab.zoomed = null; renderTab(tab); }
  activateTab(tab);
  focusPane(p);
}

function renderSidebar() {
  const box = $('#sessions');
  const sessions = claudePanes();
  const waiting = sessions.filter((p) => p.status === 'waiting' || p.status === 'attention').length;
  const badge = $('#sessions-count');
  badge.textContent = waiting || '';
  badge.hidden = !waiting;
  box.hidden = !settings.sidebar || !sessions.length;
  if (box.hidden) return;
  const focused = document.activeElement?.dataset?.pane; // the list is rebuilt, keyboard focus has to survive
  const list = $('#session-list');
  list.replaceChildren(...sessions.map((p) => {
    const row = el('button', 'srow' + (p === activePane() ? ' current' : ''));
    row.dataset.status = p.status;
    row.dataset.pane = p.id;
    if (p === activePane()) row.setAttribute('aria-current', 'true');
    const top = el('span', 'stop');
    const name = el('span', 'sname');
    name.textContent = sessionName(p);
    const dot = el('span', 'dot');
    top.append(dot, name);
    const task = el('span', 'stask');
    task.textContent = paneLabel(p) === agentName(p) || p.team ? tabLabel(p.tab) : paneLabel(p);
    const state = el('span', 'sstate');
    state.textContent = statusName(p.status) + (p.status === 'working' ? ` · ${fmtDur(Date.now() - p.workStart)}` : '');
    row.append(top, task, state);
    row.title = p.cwd || '';
    row.addEventListener('click', () => goToPane(p));
    return row;
  }));
  if (focused) list.querySelector(`[data-pane="${focused}"]`)?.focus();
}

function toggleSidebar() {
  if (!claudePanes().length) { toast(t('noSessionOpen')); return; }
  settings.sidebar = !settings.sidebar;
  saveSettings();
  renderSidebar();
}
$('#sessions-btn').addEventListener('click', toggleSidebar);

function jumpToAttention() {
  const all = orderedPanes();
  const found = all.filter((p) => p.status === 'waiting');
  const list = found.length ? found : all.filter((p) => p.status === 'attention');
  if (!list.length) { toast(t('noSessionWaiting')); return; }
  const here = list.indexOf(activePane());
  goToPane(list[(here + 1) % list.length]);
}

// =====================================================================
// confirm dialog + command palette
// =====================================================================
function confirmDialog(title, text, okLabel) {
  const dlg = $('#confirm');
  if (dlg.open) return Promise.resolve(false);
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-ok').textContent = okLabel;
  dlg.returnValue = '';
  dlg.showModal();
  $('#confirm-cancel').focus(); // a stray Enter must not end a session
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => { resolve(dlg.returnValue === 'ok'); activePane()?.term.focus(); }, { once: true });
  });
}

function paletteCommands() {
  const run = (label, hint, action) => ({ label, hint, action });
  const pane = activePane();
  return [
    ...claudePanes().map((p) => run(t('goTo', { name: sessionName(p) }), statusName(p.status), () => goToPane(p))),
    run(t('newClaudeIn'), kb('Ctrl+Shift+N'), () => addClaudeSession()),
    run(t('ollamaIn'), settings.ollamaModel || '', () => addClaudeSession(null, false, true)),
    run(t('teamIn'), 'Claude + Codex', () => startTeam()),
    ...(settings.recentFolders || []).slice(0, 8).flatMap((d) => [
      run(t('claudeStart', { name: folderName(d) }), d, () => addClaudeSession(d)),
      run(t('claudeResume', { name: folderName(d) }), d, () => addClaudeSession(d, true)),
      run(t('teamStart', { name: folderName(d) }), d, () => startTeam(d)),
    ]),
    run(t('nextWaiting'), kb('Ctrl+Shift+U'), jumpToAttention),
    run(t('toggleOverview'), kb('Ctrl+Shift+B'), toggleSidebar),
    run(t('newTab'), kb('Ctrl+Shift+T'), () => newTab()),
    ...SHELLS.map((s) => run(t('newTabWith', { name: s.name }), '', () => newTab({ shellId: s.id }))),
    run(t('splitRight'), kb('Ctrl+Shift+D'), () => splitPane(pane, 'row')),
    run(t('splitDown'), kb('Ctrl+Shift+E'), () => splitPane(pane, 'col')),
    run(t('arrangeGrid'), kb('Ctrl+Shift+G'), () => activeTab && regrid(activeTab)),
    run(t('maximize'), kb('Ctrl+Shift+Enter'), toggleZoom),
    run(t('closePane'), kb('Ctrl+Shift+W'), () => requestClosePane(pane)),
    run(t('search'), kb('Ctrl+Shift+F'), openSearch),
    run(t('clearTerminal'), kb('Ctrl+Shift+K'), () => pane?.term.clear()),
    ...Object.entries(THEMES).map(([id, th]) => run(t('themeNamed', { name: t(th.name) }), id === settings.theme ? t('active') : '', () => { settings.theme = id; applySettings(); saveSettings(); })),
    run(t('settings'), kb('Ctrl+,'), openSettings),
  ];
}

let paletteItems = [], paletteIndex = 0;
const paletteInput = $('#palette-input');

function renderPalette() {
  const words = paletteInput.value.toLowerCase().split(/\s+/).filter(Boolean);
  paletteItems = paletteCommands().filter((c) => { const s = `${c.label} ${c.hint}`.toLowerCase(); return words.every((w) => s.includes(w)); });
  paletteIndex = Math.min(paletteIndex, Math.max(0, paletteItems.length - 1));
  const list = $('#palette-list');
  list.replaceChildren(...paletteItems.map((c, i) => {
    const row = el('div', 'pitem' + (i === paletteIndex ? ' selected' : ''));
    row.id = `palette-item-${i}`;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', i === paletteIndex);
    const l = el('span', 'plabel'); l.textContent = c.label;
    const h = el('span', 'phint'); h.textContent = c.hint;
    row.append(l, h);
    row.addEventListener('mousedown', (e) => { e.preventDefault(); runPalette(i); });
    return row;
  }));
  if (!paletteItems.length) { const empty = el('div', 'pempty'); empty.textContent = t('noMatch'); list.appendChild(empty); }
  paletteInput.setAttribute('aria-activedescendant', paletteItems.length ? `palette-item-${paletteIndex}` : '');
  list.children[paletteIndex]?.scrollIntoView({ block: 'nearest' });
}
function openPalette() {
  if (!$('#settings').hidden || $('#confirm').open) return;
  paletteInput.value = '';
  paletteIndex = 0;
  $('#palette').hidden = false;
  renderPalette();
  paletteInput.focus();
}
function closePalette(refocus = true) {
  $('#palette').hidden = true;
  if (refocus) activePane()?.term.focus();
}
function runPalette(i) {
  const c = paletteItems[i];
  closePalette();
  if (c) c.action();
}
paletteInput.addEventListener('input', () => { paletteIndex = 0; renderPalette(); });
paletteInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
  if (e.key === 'Enter') { e.preventDefault(); runPalette(paletteIndex); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = paletteItems.length;
    if (n) { paletteIndex = (paletteIndex + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; renderPalette(); }
  }
});
$('#palette').addEventListener('mousedown', (e) => { if (e.target.id === 'palette') { e.preventDefault(); closePalette(); } });

// =====================================================================
// mt: panes (and the agents in them) control other panes, see src/mt.cjs
// =====================================================================
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const validModel = (m) => /^[\w.:/-]{1,100}$/.test(m || '');
const MT_KEYS = {
  enter: '\r', esc: '\x1b', escape: '\x1b', tab: '\t', 'shift+tab': '\x1b[Z', space: ' ', backspace: '\x7f',
  up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D',
  'ctrl+c': '\x03', 'ctrl+d': '\x04', 'ctrl+l': '\x0c', 'ctrl+u': '\x15',
};

// Agent panes get MultiTerm's hooks through `claude --settings` while the global hooks are off.
let agentCfg = { file: '', globalOn: true };
async function refreshAgentCfg() { try { agentCfg = await api.agentSettings(); } catch {} }
function agentCommand(model, shellId, claudeArgs = []) {
  const args = [...(agentCfg.globalOn || !agentCfg.file ? [] : ['--settings', `"${agentCfg.file}"`]), ...claudeArgs];
  // Windows PowerShell swallows a bare `--` on the way to a program, quoted it gets through
  const sep = /^(powershell|pwsh)$/.test(shellId) ? "'--'" : '--';
  return `ollama launch claude --model ${model}${args.length ? ` ${sep} ${args.join(' ')}` : ''}`;
}
// Ollama models on Windows like to invent Linux paths (/tmp/...), which then land somewhere else
function agentHint(cwd, shellId) {
  if (mac) return [];
  const text = t('agentHint', { cwd });
  // PowerShell: single quotes are literal ($ and ` stay as they are); CMD/Bash: double quotes
  // (Windows paths can't contain ", and a trailing \ would escape the closing quote)
  const quoted = /^(powershell|pwsh)$/.test(shellId) ? `'${text.replace(/'/g, "''")}'` : `"${text.replace(/["$`]/g, '')}"`;
  return ['--append-system-prompt', quoted];
}

function findTarget(ref) {
  const s = String(ref ?? '').trim().replace(/^#/, '');
  const p = (/^\d+$/.test(s) && panes.get(Number(s))) || [...panes.values()].find((x) => x.name && x.name === s.toLowerCase());
  if (!p || p.closed) throw new Error(t('mtNoPane', { ref }));
  return p;
}
function checkName(name) {
  if (!name) return;
  if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw new Error(t('mtNameRule'));
  if ([...panes.values()].some((p) => p.name === name)) throw new Error(t('mtNameTaken', { name }));
}
const paneInfo = (p, from) => ({
  id: p.id, name: p.name, label: paneLabel(p), status: p.status, kind: p.kind, agent: p.agent,
  cwd: p.cwd || '', parent: p.parentId, tab: tabLabel(p.tab), turn: p.turn, self: p.id === from,
});

// plain text of the screen + scrollback, wrapped lines joined again
function screenText(p, lines = 120) {
  const b = p.term.buffer.active;
  const out = [];
  let prevFull = false;
  for (let i = 0; i < b.length; i++) {
    const l = b.getLine(i);
    if (!l) continue;
    const s = l.translateToString(true);
    // TUIs pad rows with spaces up to the edge, so xterm marks the next row as wrapped although
    // it's a line of its own; real wrapping only happens when text reaches the last column
    if (l.isWrapped && prevFull && out.length) out[out.length - 1] += s; else out.push(s);
    const last = l.getCell(p.term.cols - 1);
    prevFull = !!last && last.getChars().trim() !== '';
  }
  // full-screen TUIs like Claude Code pad the gap above their input box with empty lines;
  // collapsed, "the last 20 lines" really are the last 20 lines of content
  const text = out.map((s) => s.trimEnd()).filter((s, i, a) => s || (i > 0 && a[i - 1]));
  while (text.length && !text[text.length - 1]) text.pop();
  return (lines > 0 ? text.slice(-lines) : text).join('\n');
}

// don't type into a draft someone is writing in that pane right now
async function quietInput(p, maxMs = 60000) {
  const end = Date.now() + maxMs;
  while (Date.now() - (p.humanIn || 0) < 3000) {
    if (Date.now() > end) throw new Error(t('mtTyping', { id: p.id }));
    await sleep(500);
  }
}
async function typeInto(p, text) {
  let data = String(text).replace(/\r?\n/g, '\r');
  if (p.term.modes.bracketedPasteMode) data = `\x1b[200~${data}\x1b[201~`;
  Object.assign(p, { lastIn: Date.now(), sentAt: Date.now(), sentTurn: p.turn });
  api.input(p.id, data);
  // text and Enter in one chunk count as a paste in Claude, so Enter comes separately
  await sleep(Math.min(800, 200 + data.length / 10));
  p.lastIn = Date.now();
  api.input(p.id, '\r');
}

// ---------- wait ----------
const waiters = new Set(); // { rid, p, from, test(), resolve, timer }
function checkWaiters() {
  for (const w of [...waiters]) {
    const r = w.test();
    if (r) { waiters.delete(w); clearTimeout(w.timer); w.resolve(r); }
  }
}
setInterval(() => { if (waiters.size) checkWaiters(); }, 500);

function waitFor(p, { rid, from, afterTurn = null, output = '', timeout = 110 }) {
  return new Promise((resolve) => {
    const state = () => ({ id: p.id, status: p.closed ? 'closed' : p.status, turn: p.turn });
    const w = { rid, p, from, resolve };
    w.test = () => {
      if (p.closed || p.exited) return { ...state(), done: true };
      if (output) return screenText(p, 400).includes(output) ? { ...state(), done: true, matched: output } : null;
      if (p.status === 'working') return null;
      // a pane fresh from `mt run`: the shell may not even have started, and output during its
      // startup doesn't count as work, so "idle" means nothing yet – wait until it has settled
      if (p.mtFresh) {
        const now = Date.now();
        if (!p.spawnedAt || now - p.spawnedAt < 2000 || now - (p.lastOutput || 0) < IDLE_AFTER_MS) return null;
        p.mtFresh = false;
      }
      // right after a send the turn may not have started yet (hooks take a moment)
      const after = afterTurn ?? (p.sentAt && Date.now() - p.sentAt < 8000 ? p.sentTurn : null);
      if (after == null || p.turn > after) return { ...state(), done: true };
      // a send that never started a turn (a quick shell command without output) must not hang
      if (Date.now() - (p.sentAt || 0) > 8000) return { ...state(), done: true };
      return null;
    };
    w.timer = setTimeout(() => { waiters.delete(w); resolve({ ...state(), done: false }); }, Math.max(1, timeout) * 1000);
    waiters.add(w);
    checkWaiters();
  });
}
api.onMtCancel((rid) => {
  for (const w of waiters) if (w.rid === rid) { waiters.delete(w); clearTimeout(w.timer); }
});

// ---------- new panes: next to the caller (or in an own tab), without taking the focus ----------
// One word is a command line and stays as it is ("npm test && echo ok"). Several words came through a shell that
// already removed the quotes, so they are put back: mt run claude -p "two words"
function joinWords(words, shellId) {
  if (words.length < 2) return words[0].trim();
  if (/^(powershell|pwsh)$/.test(shellId)) {
    // Windows PowerShell 5.1 drops inner double quotes when it starts a program, unless they are escaped; 7 doesn't
    const inner = (w) => (shellId === 'powershell' ? w.replace(/(\\*)"/g, '$1$1\\"') : w);
    const quoted = words.map((w) => (/^[\w./\\:=+-]+$/.test(w) ? w : `'${inner(w).replace(/'/g, "''")}'`));
    return (quoted[0].startsWith("'") ? '& ' : '') + quoted.join(' ');
  }
  if (shellId === 'cmd') return words.map((w) => (/[\s&|<>^()]/.test(w) || !w ? `"${w}"` : w)).join(' ');
  return words.map((w) => (/^[\w./:=@%+,-]+$/.test(w) ? w : `'${w.replace(/'/g, "'\\''")}'`)).join(' ');
}
function mtPlace(src, opts, { tab: ownTab, down }) {
  const o = { ...opts, eager: true };
  if (ownTab || !src) {
    return panes.get(newTab(o, null, o.name || null, false).activePane);
  }
  const tab = src.tab;
  const found = findNode(tab.root, src.id);
  const hadFocus = src.el.contains(document.activeElement);
  const fresh = createPane(tab, o);
  const node = found.node;
  delete node.paneId;
  Object.assign(node, { type: 'split', dir: down ? 'col' : 'row', ratio: 0.5, a: leaf(src.id), b: leaf(fresh.id) });
  tab.zoomed = null;
  renderTab(tab);
  if (hadFocus) requestAnimationFrame(() => src.term.focus()); // re-attaching the element drops the focus
  return fresh;
}

// ready = Claude reported its SessionStart (with hooks) or its startup output went quiet
async function agentReady(p, maxMs = 90000) {
  const end = Date.now() + maxMs;
  while (Date.now() < end) {
    if (p.closed || p.exited) throw new Error(t('mtAgentGone'));
    if (p.hooked) { await sleep(1500); return; }
    // without hook reports (node missing, hooks broken) the startup output going quiet has to do
    const quietFor = Date.now() - p.lastOutput, up = p.spawnedAt ? Date.now() - p.spawnedAt : 0;
    if (p.lastOutput && quietFor > 2500 && up > (agentCfg.file && p.kind !== 'codex' ? 20000 : 6000) && !DIALOG_RE.test(screenText(p, 12))) return;
    await sleep(300);
  }
  throw new Error(t('mtAgentNotReady'));
}

// ---------- notes to the parent pane ----------
// Claude Code's permission/selection dialogs ("Do you want to proceed?", "❯ 1. Yes", "Esc to cancel")
const DIALOG_RE = /Esc to (cancel|go back)|Do you want to |❯\s*\d+\.\s|Enter to (confirm|continue|select)|enter (confirm|continue) ·|Trust this folder\?|Hooks need review/i;
function notifyParent(p, reason, message) {
  if (!settings.agentNotes || !p.mtNotify || !p.parentId) return;
  const parent = panes.get(p.parentId);
  if (!parent || parent.closed || parent.exited || !isAgent(parent)) return;
  // the parent is already waiting for exactly this pane
  if ([...waiters].some((w) => w.p === p && w.from === parent.id)) return;
  const who = `Pane #${p.id}${p.name ? ` ${t('quoted', { text: p.name })}` : ''}`;
  const note = reason === 'bell'
    ? t('noteNeeds', { who, id: p.id, message: message ? ` (${message.trim().replace(/\s+/g, ' ').slice(0, 120)})` : '' })
    : p.lastTask ? t('noteTaskDone', { who, n: p.lastTask }) : t('noteDone', { who, id: p.id });
  if (reason !== 'bell') p.lastTask = 0;
  if (p.lastNote === note && Date.now() - p.lastNoteAt < 5000) return; // hooks can report the same thing twice
  Object.assign(p, { lastNote: note, lastNoteAt: Date.now() });
  (async () => {
    // never into a permission dialog (the text would answer it) nor into your draft
    const end = Date.now() + 120000;
    // without hooks a dialog isn't reported, so look at the screen for one
    const dialogOpen = () => !parent.hooked && DIALOG_RE.test(screenText(parent, 12));
    while (needsApproval(parent) || Date.now() - (parent.humanIn || 0) < 3000 || dialogOpen()) {
      if (Date.now() > end || parent.closed || parent.exited) return;
      await sleep(1000);
    }
    if (!parent.closed && isAgent(parent)) await typeInto(parent, note);
  })();
}

// ---------- the calls ----------
api.onMtCall(async ({ rid, from, op, args, agent }) => {
  // a hand-started Claude without hooks would otherwise count as a shell and get no notes
  const caller = panes.get(from);
  if (agent && caller && !caller.closed && !isAgent(caller)) {
    caller.kind = agent;
    updateHeader(caller);
    renderTabBar();
  }
  try { api.mtReply({ rid, ok: true, result: await mtOp(op, args, from, rid) }); }
  catch (e) { api.mtReply({ rid, ok: false, error: e.message }); }
});

async function mtOp(op, a, from, rid) {
  const src = panes.get(from) && !panes.get(from).closed ? panes.get(from) : null;
  const notSelf = (p) => { if (p.id === from) throw new Error(t('mtOwnPane')); return p; };
  teamGuard(src, op, a);
  switch (op) {
    case 'task': return taskOp(src, a);
    case 'ls': return orderedPanes().filter((p) => !src?.team || src.role === 'chief' || p.team === src.team).map((p) => paneInfo(p, from));
    case 'run': {
      const words = (a.words || []).map(String);
      if (!words.join('').trim()) throw new Error(t('mtNoCommand'));
      checkName(a.name);
      const plain = words.join(' ').trim();
      const kind = /^(claude|ollama\s+launch\s+claude)\b/i.test(plain) ? 'claude' : /^codex(?!\s+(exec|e|review|login|logout|mcp|sandbox|debug)\b)(\s|$)/i.test(plain) ? 'codex' : 'shell';
      const shellId = kind !== 'shell' ? settings.claudeShell : src && !isAgent(src) ? src.shellId : settings.defaultShell;
      const command = joinWords(words, shellId);
      const p = mtPlace(src, { shellId, cwd: a.cwd || src?.cwd, command, kind, name: a.name, parentId: src ? from : 0, notify: a.notify }, a);
      p.mtFresh = true;
      return { id: p.id, name: p.name, command };
    }
    case 'agent': {
      checkName(a.name);
      const model = String(a.model || settings.ollamaModel || '').trim();
      if (!validModel(model)) throw new Error(t('mtBadModel', { model }));
      await refreshAgentCfg();
      const cwd = a.cwd || src?.cwd;
      const p = mtPlace(src, {
        shellId: settings.claudeShell, cwd, command: agentCommand(model, settings.claudeShell, cwd ? agentHint(cwd, settings.claudeShell) : []),
        kind: 'claude', agent: model, name: a.name, parentId: src ? from : 0, notify: a.notify,
      }, a);
      const r = { id: p.id, name: p.name, model };
      if (!a.task) return r;
      try {
        await agentReady(p);
        await quietInput(p);
        await typeInto(p, a.task);
        return { ...r, sent: true };
      } catch (e) { return { ...r, sent: false, error: e.message }; }
    }
    case 'send': {
      const p = notSelf(findTarget(a.target));
      if (p.exited) throw new Error(t('mtIsExited', { id: p.id }));
      if (needsApproval(p) && !a.force) throw new Error(t('mtNeedsApproval', { id: p.id }));
      await quietInput(p);
      const turn = p.turn;
      await typeInto(p, String(a.text ?? ''));
      if (!a.wait) return { id: p.id };
      return { id: p.id, wait: await waitFor(p, { rid, from, afterTurn: turn, timeout: a.timeout }) };
    }
    case 'keys': {
      const p = notSelf(findTarget(a.target));
      const seq = (a.keys || []).map((k) => {
        const key = String(k);
        if (MT_KEYS[key.toLowerCase()]) return MT_KEYS[key.toLowerCase()];
        if ([...key].length === 1) return key;
        throw new Error(t('mtBadKey', { key }));
      });
      for (const s of seq) { p.lastIn = Date.now(); api.input(p.id, s); await sleep(80); }
      // answering a permission prompt puts Claude back to work, like a person pressing the key would
      if (p.status === 'waiting') { p.lastOutput = Date.now(); setStatus(p, 'working'); }
      return { id: p.id };
    }
    case 'wait': return waitFor(notSelf(findTarget(a.target)), { rid, from, output: String(a.output || ''), timeout: a.timeout });
    case 'read': {
      const p = findTarget(a.target);
      return { id: p.id, status: p.status, text: screenText(p, Number(a.lines) || 0) };
    }
    case 'kill': {
      const p = notSelf(findTarget(a.target));
      // agents may only close what was started through mt, never your own sessions
      if (!p.parentId || p.team) throw new Error(t('mtNotYours', { id: p.id }));
      closePane(p);
      return { id: p.id };
    }
    default: throw new Error(t('mtUnknown', { op }));
  }
}

api.onData(({ id, data }) => { const p = panes.get(id); if (p) { p.term.write(data); noteOutput(p); } });
api.onExit(({ id, exitCode }) => {
  const p = panes.get(id);
  if (!p || p.closed) return;
  if (!exitCode) { closePane(p); return; }
  p.exited = true;
  setStatus(p, 'exited');
  p.term.write(`\r\n\x1b[90m${t('exitedWith', { code: exitCode })}\x1b[0m`);
});

// Restored Claude panes continue their last conversation. If several panes share a
// folder, `--continue` would open the same conversation twice, so they get the picker.
let restoreFolderCount = new Map();
function countClaudeFolders(layouts) {
  const m = new Map();
  const walk = (l) => { if (!l) return; if (l.dir) { walk(l.a); walk(l.b); } else if (l.kind === 'claude' && l.cwd && !l.sessionId) m.set(l.cwd, (m.get(l.cwd) || 0) + 1); };
  layouts.forEach(walk);
  return m;
}
const restoredTeams = new Map();
function restoreOpts(l) {
  const team = l.team && restoredTeams.get(l.team);
  if (team && team.dirs[l.role]) {
    // the agent had already ended: only its shell comes back, still as part of the team
    if (l.kind === 'shell') return { shellId: l.shell, cwd: l.cwd, name: l.name, team, role: l.role };
    return { ...teamPaneOpts(team, l.role, l.name, l.sessionId), cwd: team.dirs[l.role] };
  }
  if (l.team) return { shellId: l.shell, name: l.name }; // its folders are gone
  if (l.kind === 'codex') {
    const id = /^[0-9a-f-]{36}$/i.test(l.sessionId || '') ? l.sessionId : '--last';
    return { shellId: l.shell, cwd: l.cwd, name: l.name, kind: 'codex', sessionId: l.sessionId, command: `codex resume ${id}` };
  }
  if (l.kind !== 'claude') return { shellId: l.shell, cwd: l.cwd, name: l.name };
  // an Ollama agent comes back as one, with the same model
  if (l.agent && validModel(l.agent)) {
    const resume = /^[0-9a-f-]{36}$/i.test(l.sessionId || '') ? ['--resume', l.sessionId] : ['--continue'];
    return { shellId: l.shell, cwd: l.cwd, kind: 'claude', agent: l.agent, name: l.name, sessionId: l.sessionId, command: agentCommand(l.agent, l.shell, resume) };
  }
  // with hooks every pane knows its exact conversation
  if (/^[0-9a-f-]{36}$/i.test(l.sessionId || '')) {
    return { shellId: l.shell, cwd: l.cwd, kind: 'claude', command: `claude --resume ${l.sessionId}`, sessionId: l.sessionId };
  }
  const flag = (restoreFolderCount.get(l.cwd) || 0) > 1 ? '--resume' : '--continue';
  return { shellId: l.shell, cwd: l.cwd, kind: 'claude', command: `claude ${flag}` };
}

function serialize(node) {
  if (node.type === 'leaf') {
    const p = panes.get(node.paneId);
    return p ? { shell: p.shellId, cwd: p.cwd, kind: p.kind, sessionId: p.sessionId || undefined, agent: p.agent || undefined, name: p.name || undefined, team: p.team?.id, role: p.role || undefined } : {};
  }
  return { dir: node.dir, ratio: +node.ratio.toFixed(3), a: serialize(node.a), b: serialize(node.b) };
}
// Saved while running too: after a crash or power loss there is no beforeunload.
let savedSession = '';
function persistSession() {
  if (!tabs.length) return;
  const state = { active: tabs.indexOf(activeTab), tabs: tabs.map((tab) => ({ title: tab.customTitle, layout: serialize(tab.root) })), teams: saveTeams() };
  const json = JSON.stringify(state);
  if (json !== savedSession) { savedSession = json; api.saveSession(state); }
}

let closeConfirmed = false;
window.addEventListener('beforeunload', (e) => {
  persistSession();
  if (closeConfirmed || !settings.confirmClose) return;
  // Idle sessions come back on the next start; one that is mid-turn would lose its work.
  const busy = claudePanes().filter((p) => p.status === 'working' || p.status === 'waiting');
  if (!busy.length) return;
  e.preventDefault();
  e.returnValue = false;
  const text = busy.length === 1 ? t('quitOneBusy') : t('quitManyBusy', { n: busy.length });
  confirmDialog(t('quitQ'), text, t('quit')).then((ok) => { if (ok) { closeConfirmed = true; window.close(); } });
});

let systemLang = 'en';
(async function init() {
  const boot = await api.init();
  SHELLS = boot.shells;
  settings = boot.settings;
  systemLang = boot.systemLang;
  mac = boot.mac;
  document.documentElement.classList.toggle('mac', mac);
  api.onFullscreen((on) => document.documentElement.classList.toggle('fullscreen', on));
  applyLanguage();
  applySettings();
  if (!SHELLS.some((s) => s.id === settings.defaultShell)) settings.defaultShell = SHELLS[0].id;
  if (!SHELLS.some((s) => s.id === settings.claudeShell)) settings.claudeShell = settings.defaultShell;
  try { await document.fonts.load(`${settings.fontSize}px ${settings.fontFamily}`); } catch {}

  await refreshAgentCfg(); // restored agent panes need it for their command
  const ses = boot.session;
  if (settings.restoreSession && ses && Array.isArray(ses.tabs) && ses.tabs.length) {
    for (const team of ses.teams || []) restoredTeams.set(team.id, { ...team, tasks: team.tasks || [], messages: 0 });
    restoreFolderCount = countClaudeFolders(ses.tabs.map((saved) => saved.layout));
    for (const saved of ses.tabs) newTab({}, saved.layout, saved.title, false);
    restoredTeams.forEach(linkTeam);
    activateTab(tabs[Math.max(0, Math.min(ses.active | 0, tabs.length - 1))]);
  } else {
    newTab();
  }
  setInterval(persistSession, 10000);
})();
