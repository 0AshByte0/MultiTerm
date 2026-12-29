// Team tab, main-process side: separate Git worktrees for the workers and the files their programs start with.
// No Electron in here, so `npm test` can run it.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const WORKERS = ['claude', 'codex'];
const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'PostToolUse', 'Stop'];

const git = (cwd, ...args) => new Promise((resolve, reject) => {
  execFile('git', ['-C', cwd, ...args], { timeout: 60000, windowsHide: true }, (err, stdout, stderr) => {
    if (err) reject(new Error(String(stderr || err.message).trim())); else resolve(stdout.trim());
  });
});

// Each worker gets a worktree in <repo>/.multiterm/<id>/<worker> on its own branch, so they can't overwrite
// each other. Inside the repo, because Claude and Codex then already trust the folder.
// Without a repo (or without a commit) everyone shares the folder.
async function prepareFolders(dir, id) {
  const shared = { shared: true, dirs: { chief: dir, claude: dir, codex: dir } };
  let top, prefix;
  try {
    top = path.resolve(await git(dir, 'rev-parse', '--show-toplevel'));
    prefix = await git(dir, 'rev-parse', '--show-prefix');
    await git(dir, 'rev-parse', '--verify', 'HEAD');
  } catch { return shared; }

  const base = path.join(top, '.multiterm');
  const made = [];
  try {
    fs.mkdirSync(base, { recursive: true });
    fs.writeFileSync(path.join(base, '.gitignore'), '*\n'); // ignores itself too: the repo stays clean
    const dirs = { chief: dir };
    for (const who of WORKERS) {
      const tree = path.join(base, id, who), branch = `team/${id}-${who}`;
      await git(top, 'worktree', 'add', '-b', branch, tree, 'HEAD');
      made.push({ tree, branch });
      const sub = path.resolve(tree, prefix);
      dirs[who] = fs.existsSync(sub) ? sub : tree; // an uncommitted subfolder doesn't exist in the worktree
    }
    return { shared: false, dirs };
  } catch (err) {
    // only what was created a moment ago and is still untouched
    for (const { tree, branch } of made) {
      await git(top, 'worktree', 'remove', tree).then(() => git(top, 'branch', '-d', branch)).catch(() => {});
    }
    return { ...shared, error: err.message };
  }
}

// `codex -p multiterm` loads <CODEX_HOME>/multiterm.config.toml on top of the user's own config, which stays
// untouched. Codex itself stores in there that you trust the hooks, so only our block may ever be rewritten.
const BEGIN = '# >>> MultiTerm (this block is managed by MultiTerm)', END = '# <<< MultiTerm';
function codexProfile(old, hookScript) {
  const command = JSON.stringify(`node "${hookScript}" codex`); // a JSON string is a valid TOML string
  const block = [
    BEGIN,
    'sandbox_mode = "workspace-write"',
    'approval_policy = "on-request"',
    '',
    '[sandbox_workspace_write]',
    'network_access = true # `mt` talks to MultiTerm over 127.0.0.1',
    '',
    ...HOOK_EVENTS.flatMap((ev) => [`[[hooks.${ev}]]`, `[[hooks.${ev}.hooks]]`, 'type = "command"', `command = ${command}`, 'timeout = 3', '']),
    END,
  ].join('\n');
  const from = old.indexOf(BEGIN), to = old.indexOf(END);
  if (from < 0 || to < from) return `${block}\n${old && `\n${old}`}`;
  return old.slice(0, from) + block + old.slice(to + END.length);
}
function installCodexProfile(codexHome, hookScript) {
  const file = path.join(codexHome, 'multiterm.config.toml');
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const text = codexProfile(old, hookScript);
  if (text === old) return;
  fs.mkdirSync(codexHome, { recursive: true });
  fs.writeFileSync(file, text);
}

module.exports = { WORKERS, prepareFolders, codexProfile, installCodexProfile };
