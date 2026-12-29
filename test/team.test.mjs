// The team tab's Git worktrees and the Codex profile, without a window.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const { prepareFolders, codexProfile } = createRequire(import.meta.url)('../src/team.js');
const tmp = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'multiterm-team-')));
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { encoding: 'utf8' }).trim();

test('without a repository or commit everyone shares the folder', async () => {
  const dir = tmp();
  assert.deepEqual(await prepareFolders(dir, 'a'), { shared: true, dirs: { chief: dir, claude: dir, codex: dir } });
  git(dir, 'init', '-q');
  assert.equal((await prepareFolders(dir, 'a')).shared, true);
});

test('workers get worktrees, the repository stays clean', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'app'));
  fs.writeFileSync(path.join(dir, 'app', 'x'), '1');
  git(dir, 'init', '-q'); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'x');
  const r = await prepareFolders(path.join(dir, 'app'), 'a');
  assert.equal(r.shared, false);
  assert.equal(r.dirs.claude, path.join(dir, '.multiterm', 'a', 'claude', 'app')); // same subfolder
  assert.equal(git(r.dirs.codex, 'branch', '--show-current'), 'team/a-codex');
  assert.equal(git(dir, 'status', '--porcelain'), '');
});

test('a half-made team is taken back', async () => {
  const dir = tmp();
  git(dir, 'init', '-q'); git(dir, 'commit', '-q', '--allow-empty', '-m', 'x'); git(dir, 'branch', 'team/a-codex');
  const r = await prepareFolders(dir, 'a');
  assert.ok(r.shared && r.error);
  assert.equal(git(dir, 'worktree', 'list').split('\n').length, 1);
  assert.equal(git(dir, 'branch', '--list', 'team/a-claude'), '');
});

test('the Codex profile keeps what Codex stored in it', () => {
  const first = codexProfile('', '/a b/claude-hook.cjs');
  assert.match(first, /command = "node \\"\/a b\/claude-hook\.cjs\\" codex"/);
  assert.equal(codexProfile(first, '/a b/claude-hook.cjs'), first);
  const trusted = `${first}\n[hooks.state."x"]\ntrusted_hash = "sha256:1"\n`;
  assert.equal(codexProfile(trusted, '/a b/claude-hook.cjs'), trusted);
  assert.ok(codexProfile(trusted, '/new.cjs').endsWith('trusted_hash = "sha256:1"\n'));
});
