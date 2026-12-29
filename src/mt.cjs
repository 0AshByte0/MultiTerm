// mt – control MultiTerm panes from inside a pane (for people and coding agents).
// Talks to MultiTerm's loopback server with the port + token every pane gets through env.
const { MULTITERM_HOOK_PORT: port, MULTITERM_HOOK_TOKEN: token, MULTITERM_PANE_ID: self } = process.env;

const TEXT = {
  en: {
    help: `mt – control panes in MultiTerm (for people and AI agents)

Panes
  mt ls                         all panes: number, name, status, folder, parent pane
  mt run [opts] <command...>    run a command in a new pane (child of this pane)
  mt agent [opts] [task...]     start an Ollama agent (Claude Code with an Ollama model),
                                the task is sent as soon as it is ready
  mt read <p> [--lines N|--all] screen + scrollback as text (default: 120 lines)
  mt kill <p>                   close a pane

Talk to programs
  mt send <p> <text...>         insert text + Enter (--wait: wait for this turn,
                                --force: even if the pane is waiting for an approval)
  mt keys <p> <keys...>         press keys: enter esc tab up down left right
                                backspace ctrl+c ctrl+d y n 1 2 3 …
  mt wait <p>                   wait until the pane is no longer working
                                (--output X: until X appears). Use this instead of sleep.

Team tab (chief on top, Claude and Codex below)
  mt task ls                    the shared task list
  mt task add --to <p> <text>   chief: give a worker a task
  mt task show <n>              one task with the worker's report
  mt task redo <n> <text>       chief: send it back with feedback (limited rounds)
  mt task done <n> <report>     worker: finished or stuck, report to the chief

Options for run/agent: --name <n>  --cwd <folder>  --tab (own tab instead of a split)
  --down (split down instead of right)  --no-notify (no note to the parent pane)
  agent: --model <ollama model> (default from the MultiTerm settings)
General: --timeout <s> (default 110, below the 2 min limit of Claude's Bash tool),
  --json (exact text; otherwise piped output is reduced to ASCII).
  <p> is a pane number (5 or #5) or a name.
Exit code: 0 ok, 1 error, 2 wait timed out (the pane keeps working).

When a child pane is done or needs an approval, MultiTerm types a short note into
the parent pane (Claude and Codex sessions only, never while you are typing).`,
    unexpected: (code) => `unexpected answer from MultiTerm (HTTP ${code})`,
    error: 'error', noAnswer: 'no answer from MultiTerm', gone: 'MultiTerm is no longer running',
    status: { working: 'working', idle: 'ready', attention: 'done', waiting: 'waiting for approval', exited: 'exited', closed: 'closed' },
    noTasks: 'no tasks yet', taskWhat: 'what (ls, add, show, redo, done)', taskText: 'task number and text', taskNo: 'task number',
    task: { open: 'in progress', reported: 'reported', stopped: 'stopped without a report' }, round: (n) => `round ${n}`, taskSentTo: (n, to) => `task ${n} sent to ${to}. Its report arrives as a note, or wait: mt wait ${to}`,
    taskReported: (n) => `task ${n} reported`,
    noPanes: 'no panes', head: ['PANE', 'NAME', 'STATUS', 'TYPE', 'FROM', 'FOLDER'], thisPane: '(* = this pane)',
    outside: 'mt only works inside a MultiTerm pane.',
    missing: (what) => `missing: ${what}. Help: mt help`, command: 'command', pane: 'pane', paneText: 'pane and text', paneKeys: 'pane and keys',
    quote: (s) => ` “${s}”`,
    started: (p, cmd) => `Pane ${p} started: ${cmd}`,
    agentStarted: (p, model) => `Ollama agent ${p} (${model}) started`, taskSent: ', task sent', taskNotSent: (e) => `, task NOT sent: ${e}`,
    next: (ref) => `Next: mt wait ${ref}  then  mt read ${ref}`,
    sent: (id) => `sent to #${id}`, pressed: (id) => `keys pressed in #${id}`, closed: (id) => `Pane #${id} closed`,
    unknown: (cmd) => `unknown command “${cmd}”. Help: mt help`,
    still: (id) => `#${id} is still working (timed out) – again: mt wait ${id}`,
    matched: (id, text, status) => `#${id}: “${text}” appeared (status: ${status})`,
  },
  de: {
    help: `mt – Panes in MultiTerm steuern (auch für KI-Agenten)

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

Team-Tab (oben der Chef, darunter Claude und Codex)
  mt task ls                    die gemeinsame Aufgabenliste
  mt task add --to <p> <text>   Chef: einem Mitarbeiter eine Aufgabe geben
  mt task show <n>              eine Aufgabe mit dem Bericht des Mitarbeiters
  mt task redo <n> <text>       Chef: mit Anmerkungen zurückgeben (begrenzte Runden)
  mt task done <n> <bericht>    Mitarbeiter: fertig oder kommt nicht weiter, Bericht an den Chef

Optionen für run/agent: --name <n>  --cwd <ordner>  --tab (eigener Tab statt Teilung)
  --down (unten statt rechts teilen)  --no-notify (keine Meldung an die Eltern-Pane)
  agent: --model <ollama-modell> (Standard aus den MultiTerm-Einstellungen)
Allgemein: --timeout <s> (Standard 110, unter dem 2-min-Limit von Claudes Bash-Werkzeug),
  --json (exakter Text; sonst wird umgeleitete Ausgabe auf ASCII vereinfacht).
  <p> ist eine Pane-Nummer (5 oder #5) oder ein Name.
Exit-Code: 0 ok, 1 Fehler, 2 wait ist abgelaufen (die Pane arbeitet weiter).

Wenn eine Kind-Pane fertig ist oder eine Freigabe braucht, tippt MultiTerm eine kurze
Meldung in die Eltern-Pane (nur in Claude- und Codex-Sessions, nie während du tippst).`,
    unexpected: (code) => `MultiTerm antwortet unerwartet (HTTP ${code})`,
    error: 'Fehler', noAnswer: 'Keine Antwort von MultiTerm', gone: 'MultiTerm läuft nicht mehr',
    status: { working: 'arbeitet', idle: 'bereit', attention: 'fertig', waiting: 'wartet auf Freigabe', exited: 'beendet', closed: 'geschlossen' },
    noTasks: 'noch keine Aufgaben', taskWhat: 'was (ls, add, show, redo, done)', taskText: 'Aufgabennummer und Text', taskNo: 'Aufgabennummer',
    task: { open: 'in Arbeit', reported: 'gemeldet', stopped: 'ohne Bericht beendet' }, round: (n) => `Runde ${n}`, taskSentTo: (n, to) => `Aufgabe ${n} an ${to} geschickt. Der Bericht kommt als Meldung, oder warten: mt wait ${to}`,
    taskReported: (n) => `Aufgabe ${n} gemeldet`,
    noPanes: 'keine Panes', head: ['PANE', 'NAME', 'STATUS', 'ART', 'VON', 'ORDNER'], thisPane: '(* = diese Pane)',
    outside: 'mt läuft nur in einer MultiTerm-Pane.',
    missing: (what) => `Fehlt: ${what}. Hilfe: mt help`, command: 'Befehl', pane: 'Pane', paneText: 'Pane und Text', paneKeys: 'Pane und Tasten',
    quote: (s) => ` „${s}“`,
    started: (p, cmd) => `Pane ${p} gestartet: ${cmd}`,
    agentStarted: (p, model) => `Ollama-Agent ${p} (${model}) gestartet`, taskSent: ', Aufgabe geschickt', taskNotSent: (e) => `, Aufgabe NICHT geschickt: ${e}`,
    next: (ref) => `Weiter mit: mt wait ${ref}  dann  mt read ${ref}`,
    sent: (id) => `an #${id} geschickt`, pressed: (id) => `Tasten an #${id} gedrückt`, closed: (id) => `Pane #${id} geschlossen`,
    unknown: (cmd) => `Unbekannter Befehl „${cmd}“. Hilfe: mt help`,
    still: (id) => `#${id} arbeitet noch (Wartezeit abgelaufen) – erneut: mt wait ${id}`,
    matched: (id, text, status) => `#${id}: „${text}“ ist erschienen (Status: ${status})`,
  },
};
const T = TEXT[process.env.MULTITERM_LANG] || TEXT.en;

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

const VALUE_OPTS = new Set(['--name', '--cwd', '--model', '--lines', '--timeout', '--output', '--to']);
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
    // Claude Code sets CLAUDECODE=1 for its tools: and Codex a thread id: so MultiTerm knows the
    // calling pane is an agent even when it was started by hand and the hooks are off
    const body = JSON.stringify({ op, args, agent: process.env.CLAUDECODE === '1' ? 'claude' : process.env.CODEX_THREAD_ID ? 'codex' : '' });
    const req = require('http').request({
      host: '127.0.0.1', port, path: '/mt', method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-multiterm-token': token, 'x-multiterm-pane': self },
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { data += d; });
      res.on('end', () => {
        let r;
        try { r = JSON.parse(data); } catch { return reject(new Error(T.unexpected(res.statusCode))); }
        if (!r.ok) return reject(new Error(r.error || T.error));
        resolve(r.result);
      });
    });
    req.setTimeout((waitSec + 30) * 1000, () => req.destroy(new Error(T.noAnswer)));
    req.on('error', (e) => reject(e.code === 'ECONNREFUSED' ? new Error(T.gone) : e));
    req.end(body);
  });
}

const ref = (r) => `#${r.id}${r.name ? T.quote(r.name) : ''}`;
const pad = (s, n) => String(s).padEnd(n);
const STATUS = T.status;

function printLs(list) {
  if (!list.length) { console.log(T.noPanes); return; }
  const rows = list.map((p) => [
    `#${p.id}${p.self ? '*' : ''}`, p.name || p.label, STATUS[p.status] || p.status,
    p.kind === 'claude' ? (p.agent || 'claude') : p.kind, p.parent ? `#${p.parent}` : '', p.cwd || '',
  ]);
  const head = T.head;
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  for (const r of [head, ...rows]) console.log(r.map((c, i) => (i === r.length - 1 ? c : pad(c, w[i]))).join('  ').trimEnd());
  console.log(T.thisPane);
}

async function main() {
  const { cmd, args, opts } = parse(process.argv.slice(2));
  if (!cmd || cmd === 'help' || opts.help) { console.log(T.help); return 0; }
  if (!port || !token || !self) { console.error(T.outside); return 1; }
  const timeout = Math.max(1, Number(opts.timeout) || 110);
  // JSON escapes everything outside ASCII, so --json is exact in every shell
  const json = (r) => JSON.stringify(r, null, 2).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const out = (r, text) => { if (opts.json) console.log(json(r)); else if (text != null) console.log(text); };
  const need = (n, what) => { if (args.length < n) throw new Error(T.missing(what)); };
  // default folder: where mt is called (an agent's working folder), not where its pane started
  const where = { name: opts.name, cwd: require('path').resolve(opts.cwd || '.'), tab: !!opts.tab, down: !!opts.down, notify: !opts['no-notify'] };

  switch (cmd) {
    case 'ls': {
      const r = await call('ls', {});
      if (opts.json) out(r); else printLs(r);
      return 0;
    }
    case 'run': {
      need(1, T.command);
      const r = await call('run', { ...where, words: args });
      out(r, T.started(ref(r), r.command));
      return 0;
    }
    case 'agent': {
      const task = args.join(' ').trim();
      const r = await call('agent', { ...where, model: opts.model, task }, task ? 90 : 0);
      out(r, `${T.agentStarted(ref(r), r.model)}${task ? (r.sent ? T.taskSent : T.taskNotSent(r.error)) : ''}.\n${T.next(r.name || r.id)}`);
      return 0;
    }
    case 'send': {
      need(2, T.paneText);
      const r = await call('send', { target: args[0], text: args.slice(1).join(' '), force: !!opts.force, wait: !!opts.wait, timeout }, opts.wait ? timeout : 60);
      if (r.wait) { out(r, waitText(r.wait)); return r.wait.done ? 0 : 2; }
      out(r, T.sent(r.id));
      return 0;
    }
    case 'task': {
      need(1, T.taskWhat);
      const [sub, ...rest] = args;
      if (['show', 'redo', 'done'].includes(sub) && !rest.length) throw new Error(T.missing(T.taskNo));
      if (['redo', 'done'].includes(sub) && rest.length < 2) throw new Error(T.missing(T.taskText));
      const line = (x) => `${x.n}  ${x.to}  ${T.task[x.state]}  (${T.round(x.round)})`;
      const r = await call('task', sub === 'add' ? { sub, to: opts.to, text: rest.join(' ') } : { sub, n: String(rest[0] ?? '').replace(/^#/, ''), text: rest.slice(1).join(' ') }, 90);
      if (sub === 'ls') out(r, r.length ? r.map((x) => `${line(x)}  ${x.text.replace(/\s+/g, ' ').slice(0, 80)}`).join('\n') : T.noTasks);
      else if (sub === 'show') out(r, `${line(r)}\n\n${r.text}${r.result ? `\n\n---\n${r.result}` : ''}`);
      else out(r, sub === 'done' ? T.taskReported(r.n) : T.taskSentTo(r.n, r.to));
      return 0;
    }
    case 'keys': {
      need(2, T.paneKeys);
      const r = await call('keys', { target: args[0], keys: args.slice(1) });
      out(r, T.pressed(r.id));
      return 0;
    }
    case 'wait': {
      need(1, T.pane);
      const r = await call('wait', { target: args[0], output: opts.output, timeout }, timeout);
      out(r, waitText(r));
      return r.done ? 0 : 2;
    }
    case 'read': {
      need(1, T.pane);
      const r = await call('read', { target: args[0], lines: opts.all ? 0 : Number(opts.lines) || 120 });
      if (opts.json) out(r); else process.stdout.write(r.text + '\n');
      return 0;
    }
    case 'kill': {
      need(1, T.pane);
      const r = await call('kill', { target: args[0] });
      out(r, T.closed(r.id));
      return 0;
    }
    default:
      throw new Error(T.unknown(cmd));
  }
}

function waitText(r) {
  const s = STATUS[r.status] || r.status;
  if (!r.done) return T.still(r.id);
  if (r.matched) return T.matched(r.id, r.matched, s);
  return `#${r.id}: ${s}`;
}

main().then((code) => process.exit(code), (e) => { console.error(`mt: ${e.message}`); process.exit(1); });
