// End-to-end check in a real MultiTerm window with its own profile. Never touches your settings,
// your session or ~/.claude. Usage: npm run smoke [-- <folder for screenshots>]
import { execFileSync, spawn } from 'node:child_process';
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
const git = (...args) => execFileSync('git', ['-C', work, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args]);
git('init', '-q'); git('commit', '-q', '--allow-empty', '-m', 'start');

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

  // a restored session draws its screen before its first hook: that guess of "working" must not stick
  Object.assign(first, { hooked: false, lastActive: Date.now() + 60000 }); setStatus(first, 'working');
  const started = `'{"hook_event_name":"SessionStart","session_id":"x"}'`;
  await ran(first, win ? `${started} | node "$env:APPDATA_MT/claude-hook.cjs"` : `echo ${started} | node "$APPDATA_MT/claude-hook.cjs"`, 10);
  check('session start ends the guessed status', window.__hooks.some((h) => h.event === 'SessionStart' && h.status === 'idle'), JSON.stringify(window.__hooks));

  // quotes survive `mt run` with several words (PowerShell itself needs \" to hand a quote to mt.cmd)
  const q = win ? '\\"' : '"';
  await ran(first, `mt run --name quoted node -p '${q}two words, ${q} + process.argv.length'`, 8);
  const quoted = () => [...panes.values()].find((p) => p.name === 'quoted');
  check('mt run keeps quoted arguments', await until(() => quoted() && text(quoted()).includes('two words, 1')), quoted() && text(quoted()));
  if (quoted()) closePane(quoted());

  // team tab, with stand-ins for claude and codex that echo what they are told
  // never go on with the real ones: that would be a paid session
  await ran(first, win ? "(Get-Command claude, codex).Source | % { 'FROM ' + (Split-Path $_ | Split-Path -Leaf) }" : 'for c in claude codex; do echo FROM $(basename $(dirname $(command -v $c))); done', 9);
  const standIns = (text(first).match(/^FROM stand-ins/gm) || []).length === 2;
  check('claude and codex are stand-ins', standIns, text(first));
  if (standIns) {
    await startTeam(work);
    const team = activePane().team;
    const by = (role) => [...panes.values()].find((p) => p.team && p.role === role);
    const root = activeTab.root;
    check('team layout: chief on top, claude left, codex right', team && root.dir === 'col' && root.a.paneId === by('chief').id
      && root.b.dir === 'row' && root.b.a.paneId === by('claude').id && root.b.b.paneId === by('codex').id, JSON.stringify(root));
    check('workers have their own worktrees', !team.shared && team.dirs.claude !== team.dirs.codex && /\.multiterm/.test(team.dirs.codex), JSON.stringify(team.dirs));
    check('team programs start', await until(() => ['chief', 'claude', 'codex'].every((r) => /FAKE READY/.test(text(by(r))))), text(by('codex')));
    const call = (role, op, a) => mtOp(op, a, by(role).id, 0).then((r) => ({ r }), (e) => ({ e: e.message }));
    const given = await call('chief', 'task', { sub: 'add', to: by('codex').name, text: 'say "hi"' });
    check('chief hands out a task', given.r?.n === 1 && await until(() => /GOT:.*say "hi"/.test(text(by('codex')).replace(/\n/g, ' '))), JSON.stringify(given) + text(by('codex')));
    check('a worker cannot hand out tasks', (await call('codex', 'task', { sub: 'add', to: 'claude', text: 'x' })).e === t('teamChiefOnly'));
    check('a worker cannot open shells', (await call('codex', 'run', { words: ['ls'] })).e === t('teamNotAllowed', { op: 'run' }));
    check('a worker cannot read other tabs', (await call('codex', 'read', { target: first.id })).e === t('teamOnlyOwn'));
    check('a worker cannot report foreign tasks', (await call('claude', 'task', { sub: 'done', n: 1, text: 'x' })).e === t('teamNotYourTask', { n: 1 }));
    check('worker reports', (await call('codex', 'task', { sub: 'done', n: 1, text: 'all good' })).r?.state === 'reported' && (await call('chief', 'task', { sub: 'show', n: 1 })).r?.result === 'all good');
    setStatus(by('codex'), 'waiting');
    check('approvals stay with the user', (await call('chief', 'keys', { target: by('codex').id, keys: ['enter'] })).e === t('teamYourApproval', { id: by('codex').id }));
    // Codex' own review is no question to you, its dialog is
    const cx = by('codex'), draw = (s) => new Promise((r) => cx.term.write(`\x1b[2J\x1b[H${s}`, r));
    cx.hooked = true; setStatus(cx, 'working');
    await draw('Reviewing approval request (2s - esc to interrupt)');
    const review = codexApproval(cx, 'x');
    check('nobody types into a Codex pane under review', (await call('chief', 'send', { target: cx.id, text: 'x' })).e === t('teamYourApproval', { id: cx.id }));
    // longer than the wait for an unknown screen; like Codex, keep redrawing the timer
    for (let i = 0; i < 12; i++) {
      await sleep(500);
      await draw(`Reviewing approval request (${i}s - esc to interrupt)`);
    }
    check('a running Codex review stays quiet', cx.status === 'working' && !!cx.asking, cx.status);
    await draw('Running tests'); await review;
    check('a finished Codex review stays quiet', cx.status === 'working' && !cx.asking, cx.status);
    await draw('Reviewing approval request'); const asked = codexApproval(cx, 'x'); await sleep(500);
    await draw('Would you like to run the following command?'); await asked;
    check('a Codex question is reported', cx.status === 'waiting', cx.status);
    setStatus(cx, 'working'); await draw('something new'); await codexApproval(cx, 'x');
    check('an unknown Codex screen is reported', cx.status === 'waiting', cx.status);
    cx.hooked = false; setStatus(cx, 'idle');
    team.tasks[0].round = MAX_ROUNDS;
    check('rounds are limited', (await call('chief', 'task', { sub: 'redo', n: 1, text: 'again' })).e === t('teamRounds', { n: 1, max: MAX_ROUNDS }));
    team.messages = MAX_MESSAGES;
    check('messages are limited', (await call('chief', 'send', { target: by('claude').id, text: 'x' })).e === t('teamLimit', { n: MAX_MESSAGES }));
    const saved = JSON.parse(JSON.stringify({ layout: serialize(activeTab.root), teams: saveTeams() }));
    restoredTeams.set(team.id, saved.teams[0]);
    check('team is restored with its roles', restoreOpts(saved.layout.a).role === 'chief' && /^codex .*-p multiterm$/.test(restoreOpts(saved.layout.b.b).command), JSON.stringify(saved));
    closeTab(activeTab);
  }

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
  // stand-ins come first on every PATH, so the test never starts a real (paid) session
  const bin = path.join(data, 'stand-ins');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'fake.cjs'), "console.log('FAKE READY'); require('readline').createInterface({ input: process.stdin }).on('line', (l) => console.log('GOT: ' + l));");
  for (const name of ['claude', 'codex']) if (process.platform === 'win32') fs.writeFileSync(path.join(bin, `${name}.cmd`), '@node "%~dp0fake.cjs"\r\n');
  else fs.writeFileSync(path.join(bin, name), '#!/bin/sh\necho "FAKE READY"\nwhile IFS= read -r l; do echo "GOT: $l"; done\n', { mode: 0o755 });
  const claude = path.join(tmp, `claude-${lang}.json`);
  const foreign = { model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'foreign' }] }] } };
  fs.writeFileSync(claude, JSON.stringify(foreign));
  const shot = path.join(shots, `multiterm-${lang}.png`);
  const env = {
    ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, CODEX_HOME: path.join(tmp, `codex-${lang}`), MULTITERM_USERDATA: data, APPDATA_MT: data.replace(/\\/g, '/'), MULTITERM_CLAUDE_SETTINGS: claude, MULTITERM_SCREENSHOT: shot,
    MULTITERM_EVAL: `window.__hooks = []; api.onClaudeHook((h) => window.__hooks.push({ ...h, status: panes.get(h.id)?.status })); (${inWindow})(${JSON.stringify(work)})`,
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
