// End-to-end check in a real MultiTerm window with its own profile. Never touches your settings,
// your session or ~/.claude. Usage: npm run smoke [-- <folder for screenshots>]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'multiterm-smoke-'));
const shots = process.argv[2] ? path.resolve(process.argv[2]) : tmp;
fs.mkdirSync(shots, { recursive: true });
const work = path.join(tmp, 'demo project');
fs.mkdirSync(work);

// ---------- runs inside the window ----------
const inWindow = async (work) => {
  const win = !mac;
  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail: ok ? undefined : String(detail ?? '').slice(-1500) });
  const until = async (f, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(150); } return false; };
  const text = (p) => screenText(p, 0);
  const type = (p, s) => api.input(p.id, `${s}\r`);
  // the marker is put together by the shell, so the echo of the typed line doesn't count
  const ran = (p, cmd, n, ms) => { type(p, win ? `${cmd}; echo ('DO'+'NE${n}')` : `${cmd}; echo DO''NE${n}`); return until(() => text(p).includes(`DONE${n}`), ms); };

  // PowerShell's prompt is known; elsewhere: something is on screen and it went quiet
  const ready = (p) => p.spawnedAt && (win ? /PS /.test(text(p)) : text(p).trim() && Date.now() - p.spawnedAt > 1500 && Date.now() - p.lastOutput > 700);

  const first = activePane();
  check('shell starts', await until(() => ready(first), 60000), text(first));
  check('shell runs a command', await ran(first, 'echo hi', 1), text(first));
  check('folder is tracked', await ran(first, `cd '${work}'`, 2) && await until(() => first.cwd.toLowerCase().endsWith('demo project')), first.cwd);

  // OSC 9;9 from untrusted output
  const before = first.cwd;
  await new Promise((r) => first.term.write('\x1b]9;9;\\\\attacker.invalid\\share\x07', r));
  check('network path from output is ignored', first.cwd === before, first.cwd);
  check('local and WSL paths are accepted', isLocalDir('C:\\x') && isLocalDir('C:/x') && isLocalDir('\\\\wsl.localhost\\Ubuntu\\home') && !isLocalDir('//host/share') && !isLocalDir('\\\\host\\share'));

  // mt, called for real from the shell
  await ran(first, 'mt ls --json', 3);
  check('mt ls', /"self": true/.test(text(first)), text(first));
  await ran(first, 'mt run --name kid "echo from-the-kid"', 4);
  const kid = () => [...panes.values()].find((p) => p.name === 'kid');
  check('mt run opens a child pane', await until(() => kid()?.parentId === first.id), text(first));
  await ran(first, 'mt wait kid --output from-the-kid --timeout 60; mt read kid', 5, 90000);
  check('mt wait + read', (text(first).match(/from-the-kid/g) || []).length >= 4, text(first));
  await ran(first, 'mt send kid "exit 3"; mt kill 1', 6, 60000);
  check('failed program stays readable', await until(() => kid()?.status === 'exited'), kid() && text(kid()));
  check('mt refuses to close its own pane', text(first).includes(`mt: ${t('mtOwnPane')}`), text(first));
  closePane(kid());

  // the hook script, fed the way Claude Code does it
  const event = `'{"hook_event_name":"PermissionRequest","session_id":"x","tool_name":"Bash"}'`;
  await ran(first, win ? `${event} | node "$env:APPDATA_MT/claude-hook.cjs"` : `echo ${event} | node "$APPDATA_MT/claude-hook.cjs"`, 7);
  // the prompt that follows says "Claude is gone" again, so look at what arrived instead of the final state
  check('hook reaches the window', window.__hooks.some((h) => h.id === first.id && h.event === 'PermissionRequest' && h.tool === 'Bash'), JSON.stringify(window.__hooks));

  // hooks on/off in a redirected settings.json; foreign entries survive
  const on = await api.claudeHooksSet(true), stateOn = await api.claudeHooksGet();
  const off = await api.claudeHooksSet(false), stateOff = await api.claudeHooksGet();
  check('hooks switch on and off', on.ok && stateOn.on && off.ok && !stateOff.on, JSON.stringify([on, stateOn, off, stateOff]));

  // layout
  splitPane(first, 'row'); splitPane(activePane(), 'col'); splitPane(first, 'col');
  regrid(activeTab);
  const all = leaves(activeTab.root);
  check('four panes start', await until(() => all.length === 4 && all.every(ready), 60000), all.map(text).join('\n--\n'));
  const pasted = all[3];
  api.input(pasted.id, 'echo typed-in-pane-four\r');
  check('panes are independent', await until(() => text(pasted).includes('typed-in-pane-four')) && !text(all[1]).includes('typed-in-pane-four'));
  all.forEach((p) => p.term.clear());

  // keys: real key events, seen by the same handlers as typed ones
  const press = (key, mods = {}) => handleShortcut(new KeyboardEvent('keydown', { key, ...mods }));
  const cmd = mac ? 'metaKey' : 'ctrlKey';
  const tabsBefore = tabs.length;
  press('T', { [cmd]: true, shiftKey: true });
  check('new tab by key', tabs.length === tabsBefore + 1);
  if (mac) {
    check('Ctrl+Shift+T belongs to the program on macOS', !press('T', { ctrlKey: true, shiftKey: true }));
    check('Ctrl+C is never copy on macOS', onTermKey(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }), activePane()) === true);
  }
  closeTab(activeTab);
  check('back in the first tab', tabs.length === tabsBefore && activeTab === first.tab);

  // languages
  const other = lang === 'de' ? 'en' : 'de';
  const start = settings.language;
  openSettings();
  $('#s-lang').value = other; $('#s-lang').dispatchEvent(new Event('change'));
  check('language switches live', document.documentElement.lang === other && $('#settings h2').textContent === I18N.STRINGS[other].settings);
  $('#s-lang').value = start; $('#s-lang').dispatchEvent(new Event('change'));
  closeSettings();
  const empty = [...document.querySelectorAll('[data-i18n]')].filter((n) => !n.textContent);
  check('no empty labels', !empty.length, empty.map((n) => n.outerHTML).join());
  await until(() => $('#s-hooks').textContent, 5000); // filled once settings.json has been read
  const unnamed = [...document.querySelectorAll('button')].filter((b) => b.id !== 'confirm-ok' && !b.textContent.trim() && !b.getAttribute('aria-label'));
  check('buttons have names', !unnamed.length, unnamed.map((b) => b.outerHTML).join());
  openPalette();
  check('palette lists commands', paletteItems.length > 15);
  closePalette();
  persistSession();
  return results;
};
// ---------- end of window code ----------

async function run(lang, view) {
  const data = path.join(tmp, `profile-${lang}`);
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ language: lang, notify: false, agentNotes: false }));
  const claude = path.join(tmp, `claude-${lang}.json`);
  const foreign = { model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'foreign' }] }] } };
  fs.writeFileSync(claude, JSON.stringify(foreign));
  const shot = path.join(shots, `multiterm-${lang}.png`);
  const env = {
    ...process.env, MULTITERM_USERDATA: data, APPDATA_MT: data.replace(/\\/g, '/'), MULTITERM_CLAUDE_SETTINGS: claude, MULTITERM_SCREENSHOT: shot,
    MULTITERM_EVAL: `window.__hooks = []; api.onClaudeHook((h) => window.__hooks.push(h)); (${inWindow})(${JSON.stringify(work)})`,
    MULTITERM_EVAL2: view,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(require('electron'), [root], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const timer = setTimeout(() => child.kill(), 300000);
  await new Promise((r) => child.on('close', r));
  clearTimeout(timer);

  const line = out.split(/\r?\n/).find((l) => l.startsWith('EVAL '));
  let results = [];
  try { results = JSON.parse(line.slice(5)); } catch {}
  if (!Array.isArray(results) || !results.length) { console.log(out); results = [{ name: 'window ran the checks', ok: false, detail: line }]; }
  const add = (name, ok, detail) => results.push({ name, ok, detail });
  add('foreign hooks are kept', JSON.stringify(JSON.parse(fs.readFileSync(claude, 'utf8'))) === JSON.stringify(foreign), fs.readFileSync(claude, 'utf8'));
  add('session is saved', JSON.parse(fs.readFileSync(path.join(data, 'session.json'), 'utf8')).tabs.length > 0);
  add('no errors in the window', !/\[renderer\].*(Error|Refused|violates)/i.test(out), out);
  console.log(`\n${lang}  (screenshot: ${shot})`);
  for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : `\n${r.detail}`}`);
  return results.every((r) => r.ok);
}

const ok = [await run('en', ''), await run('de', 'openSettings()')].every(Boolean);
if (shots !== tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
process.exit(ok ? 0 : 1);
