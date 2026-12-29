# MultiTerm

**A multi-pane terminal for Windows and macOS that keeps several Claude Code sessions in view.**
See at a glance which session is working, which one is done and which one is waiting for you.

[Deutsche Fassung](README.de.md) · [Download](https://github.com/0AshByte0/MultiTerm/releases/latest) · [Changelog](CHANGELOG.md)

![Four panes with the session overview on the left](docs/screenshot.png)

<sub>Demo folders, statuses set for the screenshot.</sub>

## Install

Download the file for your system from the [latest release](https://github.com/0AshByte0/MultiTerm/releases/latest).
The apps are **not signed with a paid certificate**, so both systems warn you the first time. The release page lists SHA-256
checksums; or build it yourself, see below.

**Windows** 10 (1809 or newer) or 11, 64-bit: run `MultiTerm-Setup-<version>.exe`. If SmartScreen warns about an unknown
publisher, choose *More info → Run anyway*.

**macOS** 13 or newer, Apple Silicon: open `MultiTerm-<version>-mac-arm64.dmg` and drag MultiTerm to Applications. macOS blocks
it because it is not notarized by Apple. Allow it once in the Terminal app, again after every update:

```bash
xattr -dr com.apple.quarantine /Applications/MultiTerm.app
```

This removes the "downloaded from the internet" mark from MultiTerm only and skips Apple's malware check for it, so only do it
with a file from this page. Without the command: try to open it once, then *System Settings → Privacy & Security → Open Anyway*.

Also useful:

- [Claude Code](https://claude.com/claude-code) for the Claude features. [Node.js](https://nodejs.org) on the PATH for the
  exact status and the `mt` command. MultiTerm also works as a plain terminal without either.

Shortcuts below are for Windows. On macOS use Cmd instead of Ctrl; Ctrl+C always goes to the program in the terminal.

## Claude sessions

- **✳ Claude** in the title bar (Ctrl+Shift+N): pick a folder and `claude` starts there. Sessions arrange themselves in a grid.
- Every pane header shows title, folder and status: pulsing blue = working (with elapsed time), orange diamond = waiting for
  you, yellow = done, red = exited. The tab shows the combined status.
- **Session overview** (Ctrl+Shift+B) lists all sessions. Ctrl+Shift+U jumps to the next one that is waiting.
- If the window is in the background, the taskbar flashes (macOS: the Dock icon bounces) and a notification tells you which session needs you.
- **Exact status** (Settings → Claude → Enable) adds a small hook to `~/.claude/settings.json`. A backup is kept as
  `settings.json.multiterm-backup`, your other hooks stay, and outside MultiTerm the hook exits at once.
  Without it, the status is estimated from the output. Disable it there before you uninstall MultiTerm.
- After a restart every pane resumes its own conversation (`claude --resume <id>`, needs the hooks; otherwise `--continue`).

## Team tab: Claude and Codex together

**✳ Claude → Start team in folder…** opens a tab with three panes: the chief (Claude) on top, Claude Code and
[Codex](https://github.com/openai/codex) below. You talk to the chief, it hands out tasks and brings the results together.

- In a Git repository each worker gets its own worktree in `.multiterm/` and a branch `team/…`. They start at the last commit.
  MultiTerm never deletes them: `git worktree remove <folder>`, then `git branch -d <branch>`. Without a repository all share the folder.
- Approvals always stay with you. A task gets at most 3 rounds, and after 20 messages the team has to ask you.
- Codex runs with the profile `~/.codex/multiterm.config.toml`, your `config.toml` stays as it is. On the first start Codex asks
  whether you trust the hooks; without them its status is only estimated.

## Terminal

- Tabs and freely split panes for PowerShell, CMD, Git Bash and WSL, or zsh, bash and fish on macOS, detected automatically
- Copy and paste through the real system clipboard: Ctrl+C with a selection, Ctrl+V, right-click
- Drag tabs to sort them, drag a pane by its header onto another pane, a tab or the title bar
- Command palette (Ctrl+Shift+P), search (Ctrl+Shift+F), zoom, three themes
- Tabs, layout and folders are saved while you work and come back after a restart or a crash

All shortcuts are listed in the settings (Ctrl+,).

## `mt`: let agents control panes

Every pane has an `mt` command. With it an agent (or you) can start other panes, write to them, wait for them and read
their screen. The pane number is in the header (`#2 ↳ #1` = pane 2, started by pane 1).

```text
mt ls                                       all panes with their status
mt run [--name n] [--tab] <command>         run a command in a new pane
mt agent [--name n] [--model m] [task]      Claude Code with an Ollama model
mt send <p> <text> [--wait]                 text + Enter
mt keys <p> enter|esc|ctrl+c|…              press keys, e.g. to answer an approval
mt wait <p> [--output X]                    wait until the pane is done (exit 2 = timed out)
mt read <p> [--lines N|--all]               the screen as text
mt kill <p>                                 only panes that were started with mt
mt task ls|add|show|redo|done               the task list of a team tab
```

When a child pane is done or needs an answer, MultiTerm types a short note into the Claude or Codex session that started it, but
never into a permission dialog and never while you are typing. You can switch this off.

Any program in a pane can use `mt` to read and type into all panes, except for the workers of a team tab. See [SECURITY.md](SECURITY.md).

## Build from source

Needs Node.js 22.12 or newer.

```bash
npm ci
npm start
npm test              # texts complete in every language
npm run smoke         # opens a real window with its own profile and checks shells, mt, hooks and layout
npm run build-win     # Windows installer in dist/
npm run build-mac     # macOS disk image in dist/, only on a Mac
```

Plain JavaScript, no bundler: `src/main.js` (window, shells, hook server), `src/renderer/app.js` (layout, status, interface),
`src/mt.cjs` (the `mt` command), `src/i18n.js` (texts). To add a language, copy a block in `src/i18n.js` and `src/mt.cjs`.
Issues and pull requests are welcome.

Settings and session are stored in `%APPDATA%\multiterm`, on macOS in `~/Library/Application Support/MultiTerm`.

## License

[MIT](LICENSE). Built with [Electron](https://www.electronjs.org), [xterm.js](https://xtermjs.org) and
[node-pty](https://github.com/microsoft/node-pty) (all MIT).

MultiTerm is an independent project and is not affiliated with Anthropic or Ollama.
