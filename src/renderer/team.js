'use strict';
// Team tab: the chief on top, Claude Code and Codex below. You talk to the chief, it hands out tasks with `mt task`.
// Loaded before app.js; everything here runs later and uses its globals.
const MAX_ROUNDS = 3;   // how often one task may go back to its worker
const MAX_MESSAGES = 20; // how much a team may send to each other before you have to say something

const isAgent = (p) => p.kind !== 'shell';
const agentName = (p) => (p.kind === 'codex' ? 'Codex' : 'Claude');
const teamPanes = (team) => [...panes.values()].filter((p) => p.team === team && !p.closed);

// ---------- start / restore ----------
const quoteArg = (s) => `"${s}"`;
function teamCommand(team, role, sessionId = '') {
  const id = /^[0-9a-f-]{36}$/i.test(sessionId) ? sessionId : '';
  if (role === 'codex') return `codex ${id ? `resume ${id} ` : ''}-p multiterm`;
  const prompt = role === 'chief' ? ` --append-system-prompt-file ${quoteArg(team.promptFile)}` : '';
  return `claude${id ? ` --resume ${id}` : ''} --settings ${quoteArg(team.settingsFile)}${prompt}`;
}
const teamPaneOpts = (team, role, name, sessionId) => ({
  shellId: settings.claudeShell, cwd: team.dirs[role], kind: role === 'codex' ? 'codex' : 'claude',
  command: teamCommand(team, role, sessionId), sessionId, team, role, name,
});
// workers belong to the chief: that's who gets their "done" notes
function linkTeam(team) {
  const chief = teamPanes(team).find((p) => p.role === 'chief');
  for (const p of teamPanes(team)) if (p !== chief) { p.parentId = chief ? chief.id : 0; updateHeader(p); }
}
function freeName(base) {
  const taken = new Set([...panes.values()].map((p) => p.name));
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}${i}`;
  return name;
}

let teamStarting = false;
async function startTeam(cwd) {
  if (teamStarting) return;
  teamStarting = true;
  try {
    if (!cwd) cwd = await api.pickFolder((settings.recentFolders || [])[0]);
    if (!cwd) return;
    const names = { chief: freeName(t('teamChief')), claude: freeName('claude'), codex: freeName('codex') };
    const r = await api.teamPrepare({ dir: cwd, names, rounds: MAX_ROUNDS });
    if (!r.ok) { toast(r.error); return; }
    rememberFolder(cwd);
    const team = { ...r.team, tasks: [], messages: 0 };
    const pane = (role) => ({ opts: teamPaneOpts(team, role, names[role]) });
    newTab({}, { dir: 'col', ratio: 0.5, a: pane('chief'), b: { dir: 'row', ratio: 0.5, a: pane('claude'), b: pane('codex') } }, `Team · ${folderName(cwd)}`);
    linkTeam(team);
    if (team.shared) toast(r.warning ? t('teamNoWorktree', { error: r.warning }) : t('teamShared'));
  } finally { teamStarting = false; }
}

// ---------- what team members may do with mt ----------
// A worker must not get around its own sandbox or approvals by letting another pane do the work, so it only
// reaches its team and can't open shells. Approvals are always answered by you, never by a team member.
function teamGuard(src, op, a) {
  if (!src || !src.team) return;
  const target = () => findTarget(a.target);
  if (src.role !== 'chief') {
    if (!['ls', 'read', 'wait', 'send', 'task'].includes(op)) throw new Error(t('teamNotAllowed', { op }));
    if (['read', 'wait', 'send'].includes(op) && target().team !== src.team) throw new Error(t('teamOnlyOwn'));
    if (op === 'send' && !isAgent(target())) throw new Error(t('teamNoAgent', { id: target().id }));
  }
  if ((op === 'keys' || op === 'send') && target().team === src.team) {
    if (needsApproval(target()) || !target().hooked && DIALOG_RE.test(screenText(target(), 12))) throw new Error(t('teamYourApproval', { id: target().id }));
    countMessage(src.team);
  }
}
function countMessage(team) {
  if (team.messages >= MAX_MESSAGES) throw new Error(t('teamLimit', { n: MAX_MESSAGES }));
  team.messages++;
}

// ---------- mt task: the shared list ----------
// states: open (being worked on) → reported (worker called `done`) or stopped (turn over, no report) → open again with `redo`
const openTask = (p) => p.team && p.team.tasks.find((x) => x.to === p.role && x.state === 'open');
// the worker's turn ended without a report (or it was interrupted): the task no longer blocks it
function settleTask(p) {
  const task = openTask(p);
  if (task) task.state = 'stopped';
}
const taskInfo = (x) => ({ n: x.n, to: x.name, state: x.state, round: x.round, text: x.text, result: x.result });

async function deliverTask(team, task, text) {
  const p = teamPanes(team).find((x) => x.role === task.to);
  if (!p || p.exited || !isAgent(p)) throw new Error(t('teamGone', { name: task.name }));
  if (needsApproval(p)) throw new Error(t('teamYourApproval', { id: p.id }));
  if (p.status === 'working') throw new Error(t('teamBusy', { name: task.name }));
  if (!p.hooked) await agentReady(p, 60000);
  await quietInput(p, 20000);
  countMessage(team);
  await typeInto(p, t('teamTask', { n: task.n, round: task.round, max: MAX_ROUNDS, text, dir: team.dirs[task.to] }));
}

async function taskOp(src, a) {
  if (!src || !src.team) throw new Error(t('teamOutside'));
  const team = src.team;
  const find = () => {
    const task = team.tasks.find((x) => x.n === Number(a.n));
    if (!task) throw new Error(t('teamNoTask', { n: a.n }));
    return task;
  };
  const chiefOnly = () => { if (src.role !== 'chief') throw new Error(t('teamChiefOnly')); };
  const text = String(a.text || '').trim();
  switch (a.sub) {
    case 'ls': return team.tasks.map(taskInfo);
    case 'show': return taskInfo(find());
    case 'add': {
      chiefOnly();
      if (!text) throw new Error(t('teamNoText'));
      const p = teamPanes(team).find((x) => x.role !== 'chief' && (x.name === a.to || x.role === a.to || String(x.id) === String(a.to || '').replace(/^#/, '')));
      if (!p) throw new Error(t('teamWho', { names: teamPanes(team).filter((x) => x.role !== 'chief').map((x) => x.name).join(', ') }));
      // right after a delivery the worker's status hasn't changed yet
      if (openTask(p) && (p.status === 'working' || Date.now() - (p.sentAt || 0) < 8000)) throw new Error(t('teamBusy', { name: p.name }));
      settleTask(p);
      const task = { n: team.tasks.reduce((m, x) => Math.max(m, x.n), 0) + 1, to: p.role, name: p.name, state: 'open', round: 1, text, result: '' };
      team.tasks.push(task);
      try { await deliverTask(team, task, text); } catch (e) { team.tasks.splice(team.tasks.indexOf(task), 1); throw e; }
      return taskInfo(task);
    }
    case 'redo': {
      chiefOnly();
      const task = find();
      if (!text) throw new Error(t('teamNoText'));
      if (task.round >= MAX_ROUNDS) throw new Error(t('teamRounds', { n: task.n, max: MAX_ROUNDS }));
      if (team.tasks.some((x) => x !== task && x.to === task.to && x.state === 'open')) throw new Error(t('teamBusy', { name: task.name }));
      const before = { ...task };
      Object.assign(task, { state: 'open', round: task.round + 1, result: '' });
      try { await deliverTask(team, task, text); } catch (e) { Object.assign(task, before); throw e; }
      return taskInfo(task);
    }
    case 'done': {
      const task = find();
      if (src.role !== task.to) throw new Error(t('teamNotYourTask', { n: task.n }));
      if (!text) throw new Error(t('teamNoText'));
      Object.assign(task, { state: 'reported', result: text.slice(0, 8000) });
      src.lastTask = task.n; // named in the note the chief gets once the worker's turn is over
      return taskInfo(task);
    }
    default: throw new Error(t('mtUnknown', { op: `task ${a.sub || ''}` }));
  }
}

// ---------- session.json ----------
const saveTeams = () => [...new Set([...panes.values()].map((p) => p.team).filter(Boolean))];
