# MultiTerm

**A multi-pane terminal for Windows that keeps several Claude Code sessions in view.**
See at a glance which session is working, which one is done and which one is waiting for you.

[Deutsche Fassung](README.de.md) · [Download](https://github.com/0AshByte0/MultiTerm/releases/latest) · [Changelog](CHANGELOG.md)

![Four panes with the session overview on the left](docs/screenshot.png)

<sub>Demo folders, statuses set for the screenshot.</sub>

## Install

Download `MultiTerm-Setup-<version>.exe` from the [latest release](https://github.com/0AshByte0/MultiTerm/releases/latest).

- Windows 10 (1809 or newer) or Windows 11, 64-bit.
- The installer is **not code-signed**, so Windows SmartScreen warns about an unknown publisher. The release page lists its
  SHA-256 checksum; or build it yourself, see below.
- [Claude Code](https://claude.com/claude-code) for the Claude features. [Node.js](https://nodejs.org) on the PATH for the
  exact status and the `mt` command. MultiTerm also works as a plain terminal without either.

## Claude sessions

- **✳ Claude** in the title bar (Ctrl+Shift+N): pick a folder and `claude` starts there. Sessions arrange themselves in a grid.
- Every pane header shows title, folder and status: pulsing blue = working (with elapsed time), orange diamond = waiting for
  you, yellow = done, red = exited. The tab shows the combined status.
- **Session overview** (Ctrl+Shift+B) lists all sessions. Ctrl+Shift+U jumps to the next one that is waiting.
- If the window is in the background, the taskbar flashes and a Windows notification tells you which session needs you.
- **Exact status** (Settings → Claude → Enable) adds a small hook to `~/.claude/settings.json`. A backup is kept as
  `settings.json.multiterm-backup`, your other hooks stay, and outside MultiTerm the hook exits at once.
  Without it, the status is estimated from the output. Disable it there before you uninstall MultiTerm.
- After a restart every pane resumes its own conversation (`claude --resume <id>`, needs the hooks; otherwise `--continue`).

## Terminal

- Tabs and freely split panes for PowerShell, CMD, Git Bash and WSL, detected automatically
- Copy and paste through the real Windows clipboard: Ctrl+C with a selection, Ctrl+V, right-click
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
```

When a child pane is done or needs an answer, MultiTerm types a short note into the Claude session that started it, but
never into a permission dialog and never while you are typing. You can switch this off.

Any program in a pane can use `mt` to read and type into all panes. See [SECURITY.md](SECURITY.md).

## Build from source

Needs Node.js 22.12 or newer.

```bash
npm ci
npm start
npm test              # texts complete in every language
npm run smoke         # opens a real window with its own profile and checks shells, mt, hooks and layout
npm run build-win     # installer in dist/
```

Plain JavaScript, no bundler: `src/main.js` (window, shells, hook server), `src/renderer/app.js` (layout, status, interface),
`src/mt.cjs` (the `mt` command), `src/i18n.js` (texts). To add a language, copy a block in `src/i18n.js` and `src/mt.cjs`.
Issues and pull requests are welcome.

Settings and session are stored in `%APPDATA%\multiterm`.

## License

[MIT](LICENSE). Built with [Electron](https://www.electronjs.org), [xterm.js](https://xtermjs.org) and
[node-pty](https://github.com/microsoft/node-pty) (all MIT).

MultiTerm is an independent project and is not affiliated with Anthropic or Ollama.
