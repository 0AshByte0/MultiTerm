// mt – control MultiTerm panes from inside a pane (for people and coding agents).
// Talks to MultiTerm's loopback server with the port + token every pane gets through env.
const { MULTITERM_HOOK_PORT: port, MULTITERM_HOOK_TOKEN: token, MULTITERM_PANE_ID: self } = process.env;

const HELP = `mt – Panes in MultiTerm steuern (auch für KI-Agenten)

Panes
  mt ls                         alle Panes: Nummer, Name, Status, Ordner, Eltern-Pane
  mt run [opts] <befehl...>     Befehl in neuer Pane starten (Kind dieser Pane)
  mt agent [opts] [aufgabe...]  Ollama-Agent (Claude Code mit Ollama-Modell) starten,
                                die Aufgabe wird geschickt, sobald er bereit ist
  mt read <p> [--lines N|--all] Bildschirm + Verlauf als Text (Standard: 120 Zeilen)
  mt kill <p>                   Pane schließen

Mit Programmen reden
  mt send <p> <text...>         Text einfügen + Enter (--wait: auf diesen Durchgang warten,
                                --force: auch wenn die Pane auf eine Freigabe wartet)
  mt keys <p> <tasten...>       Tasten drücken: enter esc tab up down left right
                                backspace ctrl+c ctrl+d y n 1 2 3 …
  mt wait <p>                   warten, bis die Pane nicht mehr arbeitet
                                (--output X: bis X erscheint). Statt sleep benutzen.

Optionen für run/agent: --name <n>  --cwd <ordner>  --tab (eigener Tab statt Teilung)
  --down (unten statt rechts teilen)  --no-notify (keine Meldung an die Eltern-Pane)
  agent: --model <ollama-modell> (Standard aus den MultiTerm-Einstellungen)
Allgemein: --timeout <s> (Standard 110, unter dem 2-min-Limit von Claudes Bash-Werkzeug),
  --json (exakter Text; sonst wird umgeleitete Ausgabe auf ASCII vereinfacht).
  <p> ist eine Pane-Nummer (5 oder #5) oder ein Name.
Exit-Code: 0 ok, 1 Fehler, 2 wait ist abgelaufen (die Pane arbeitet weiter).

Wenn eine Kind-Pane fertig ist oder eine Freigabe braucht, tippt MultiTerm eine kurze
Meldung in die Eltern-Pane (nur in Claude-Sessions, nie während du tippst).`;

// Windows PowerShell reads a program's piped output in the OEM code page, so UTF-8 umlauts and
// quotes arrive garbled (that's how agents call mt). Piped output therefore stays ASCII.
if (!process.stdout.isTTY || !process.stderr.isTTY) {
  const MAP = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue', 'ß': 'ss', '„': '"', '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '↳': '<-',
    '─': '-', '━': '-', '│': '|', '┃': '|', '╭': '+', '╮': '+', '╰': '+', '╯': '+', '┌': '+', '┐': '+', '└': '+', '┘': '+',
    '●': '*', '⏺': '*', '✻': '*', '✳': '*', '❯': '>', '›': '>', '→': '->', '✓': 'v', '✔': 'v', '✗': 'x', '·': '.' };
  const ascii = (s) => String(s).replace(/[^\x00-\x7f]/g, (c) => MAP[c] ?? '?');
  for (const stream of [process.stdout, process.stderr]) {
    if (stream.isTTY) continue;
    const write = stream.write.bind(stream);
    stream.write = (chunk, ...rest) => write(typeof chunk === 'string' ? ascii(chunk) : chunk, ...rest);
  }
}

const VALUE_OPTS = new Set(['--name', '--cwd', '--model', '--lines', '--timeout', '--output']);
const FLAG_OPTS = new Set(['--tab', '--down', '--no-notify', '--wait', '--force', '--all', '--json']);

function parse(argv) {
  const opts = {}, rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { rest.push(...argv.slice(i + 1)); break; }
    if ((rest[0] === 'run' || rest[0] === 'agent') && rest.length >= 2) {
      rest.push(a); continue; // once the command starts, its own flags belong to it
    }
    if (VALUE_OPTS.has(a)) { opts[a.slice(2)] = argv[++i]; continue; }
    if (FLAG_OPTS.has(a)) { opts[a.slice(2)] = true; continue; }
    if (a === '-h' || a === '--help') { opts.help = true; continue; }
    rest.push(a);
  }
  return { cmd: rest[0], args: rest.slice(1), opts };
}

function call(op, args, waitSec = 0) {
  return new Promise((resolve, reject) => {
    // Claude Code sets CLAUDECODE=1 for its tools: so MultiTerm knows the calling pane is a
    // Claude session even when it was started by hand and the hooks are off
    const body = JSON.stringify({ op, args, claude: process.env.CLAUDECODE === '1' });
    const req = require('http').request({
      host: '127.0.0.1', port, path: '/mt', method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-multiterm-token': token, 'x-multiterm-pane': self },
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { data += d; });
      res.on('end', () => {
        let r;
        try { r = JSON.parse(data); } catch { return reject(new Error(`MultiTerm antwortet unerwartet (HTTP ${res.statusCode})`)); }
        if (!r.ok) return reject(new Error(r.error || 'Fehler'));
        resolve(r.result);
      });
    });
    req.setTimeout((waitSec + 30) * 1000, () => req.destroy(new Error('Keine Antwort von MultiTerm')));
    req.on('error', (e) => reject(e.code === 'ECONNREFUSED' ? new Error('MultiTerm läuft nicht mehr') : e));
    req.end(body);
  });
}

const pad = (s, n) => String(s).padEnd(n);
const STATUS = { working: 'arbeitet', idle: 'bereit', attention: 'fertig', waiting: 'wartet auf Freigabe', exited: 'beendet' };

function printLs(list) {
  if (!list.length) { console.log('keine Panes'); return; }
  const rows = list.map((p) => [
    `#${p.id}${p.self ? '*' : ''}`, p.name || p.label, STATUS[p.status] || p.status,
    p.kind === 'claude' ? (p.agent || 'claude') : 'shell', p.parent ? `#${p.parent}` : '', p.cwd || '',
  ]);
  const head = ['PANE', 'NAME', 'STATUS', 'ART', 'VON', 'ORDNER'];
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  for (const r of [head, ...rows]) console.log(r.map((c, i) => (i === r.length - 1 ? c : pad(c, w[i]))).join('  ').trimEnd());
  console.log('(* = diese Pane)');
}

async function main() {
  const { cmd, args, opts } = parse(process.argv.slice(2));
  if (!cmd || cmd === 'help' || opts.help) { console.log(HELP); return 0; }
  if (!port || !token || !self) { console.error('mt läuft nur in einer MultiTerm-Pane.'); return 1; }
  const timeout = Math.max(1, Number(opts.timeout) || 110);
  // JSON escapes everything outside ASCII, so --json is exact in every shell
  const json = (r) => JSON.stringify(r, null, 2).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const out = (r, text) => { if (opts.json) console.log(json(r)); else if (text != null) console.log(text); };
  const need = (n, what) => { if (args.length < n) throw new Error(`Fehlt: ${what}. Hilfe: mt help`); };
  // default folder: where mt is called (an agent's working folder), not where its pane started
  const where = { name: opts.name, cwd: require('path').resolve(opts.cwd || '.'), tab: !!opts.tab, down: !!opts.down, notify: !opts['no-notify'] };

  switch (cmd) {
    case 'ls': {
      const r = await call('ls', {});
      if (opts.json) out(r); else printLs(r);
      return 0;
    }
    case 'run': {
      need(1, 'Befehl');
      const r = await call('run', { ...where, command: args.join(' ') });
      out(r, `Pane #${r.id}${r.name ? ` „${r.name}“` : ''} gestartet: ${r.command}`);
      return 0;
    }
    case 'agent': {
      const task = args.join(' ').trim();
      const r = await call('agent', { ...where, model: opts.model, task }, task ? 90 : 0);
      out(r, `Ollama-Agent #${r.id}${r.name ? ` „${r.name}“` : ''} (${r.model}) gestartet${task ? (r.sent ? ', Aufgabe geschickt' : `, Aufgabe NICHT geschickt: ${r.error}`) : ''}.`
        + `\nWeiter mit: mt wait ${r.name || r.id}  dann  mt read ${r.name || r.id}`);
      return 0;
    }
    case 'send': {
      need(2, 'Pane und Text');
      const r = await call('send', { target: args[0], text: args.slice(1).join(' '), force: !!opts.force, wait: !!opts.wait, timeout }, opts.wait ? timeout : 60);
      if (r.wait) { out(r, waitText(r.wait)); return r.wait.done ? 0 : 2; }
      out(r, `an #${r.id} geschickt`);
      return 0;
    }
    case 'keys': {
      need(2, 'Pane und Tasten');
      const r = await call('keys', { target: args[0], keys: args.slice(1) });
      out(r, `Tasten an #${r.id} gedrückt`);
      return 0;
    }
    case 'wait': {
      need(1, 'Pane');
      const r = await call('wait', { target: args[0], output: opts.output, timeout }, timeout);
      out(r, waitText(r));
      return r.done ? 0 : 2;
    }
    case 'read': {
      need(1, 'Pane');
      const r = await call('read', { target: args[0], lines: opts.all ? 0 : Number(opts.lines) || 120 });
      if (opts.json) out(r); else process.stdout.write(r.text + '\n');
      return 0;
    }
    case 'kill': {
      need(1, 'Pane');
      const r = await call('kill', { target: args[0] });
      out(r, `Pane #${r.id} geschlossen`);
      return 0;
    }
    default:
      throw new Error(`Unbekannter Befehl „${cmd}“. Hilfe: mt help`);
  }
}

function waitText(r) {
  const s = STATUS[r.status] || r.status;
  if (!r.done) return `#${r.id} arbeitet noch (Wartezeit abgelaufen) – erneut: mt wait ${r.id}`;
  if (r.matched) return `#${r.id}: „${r.matched}“ ist erschienen (Status: ${s})`;
  return `#${r.id}: ${s}`;
}

main().then((code) => process.exit(code), (e) => { console.error(`mt: ${e.message}`); process.exit(1); });
