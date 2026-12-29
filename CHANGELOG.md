# Changelog

## 1.2.0 – 2026-12-29
- New: team tab with a chief (Claude) on top, Claude Code and Codex below, separate Git worktrees and a shared task list (`mt task`)
- New: Codex sessions are recognized as such, with their own label, notes and restore
- Fixed: approvals that Codex reviews by itself no longer show up as "needs an answer", only real questions do
- Security: every pane has its own token, so a program can't pass itself off as another pane
- Fixed: `mt run` keeps the quotes of arguments (`mt run claude -p "two words"`)
- Fixed: a restored session no longer stays on "working" although Claude is done
- Fixed: after a window crash open `mt` calls fail at once instead of hanging

## 1.1.0 – 2026-12-24
- New: macOS version for Apple Silicon (macOS 13 or newer) with zsh, bash and fish, Cmd shortcuts and folder tracking in zsh and bash

## 1.0.0 – 2026-12-24
First public release.

- New: English and German interface, follows Windows, can be changed in the settings (also applies to `mt`)
- New: automated tests (`npm test`, `npm run smoke`)
- Security: a network path printed by a program (OSC 9;9) is no longer used as the pane's folder. Windows would have logged in to that server
- Security: the test switches (`MULTITERM_EVAL` …) only work when started from source, not in the installed app
- Security: Electron 36 → 45, integrity check for the packaged app, the window can't request permissions
- Fixed: links with hidden targets (OSC 8, as Claude Code prints them) open with Ctrl+Click
- Fixed: after a crash the window reloads and restores its tabs instead of staying blank
- Fixed: without Node.js the settings and `mt` say so, instead of every Claude session showing hook errors
- Longer messages stay on screen long enough to read them

## 0.3.1 – 2026-11-15
- `mt wait` right after `mt run` waits until the command has really run
- Claude started by hand (without hooks) is recognized on its first `mt` call and gets notes from its child panes
- Notes to the parent pane wait while a permission dialog is open there, even without hooks
- `mt read` no longer joins lines that Claude Code pads with spaces up to the edge
- Ollama agents are told their working folder and to use Windows paths

## 0.3.0 – 2026-11-15
- New: `mt` command in every pane (ls, run, agent, send, keys, wait, read, kill): agents control other panes
- New: Ollama agent (Claude Code with an Ollama model) in the Claude menu and as `mt agent`
- New: child panes report "done" / "needs an answer" to the Claude session that started them
- The pane header shows its number and parent pane (`#2 ↳ #1`)
- Agent panes come back with the same model after a restart

## 0.2.0 – 2026-11-07
- Exact Claude status through hooks, session overview, command palette, themes, drag & drop
