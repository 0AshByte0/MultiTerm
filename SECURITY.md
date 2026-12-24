# Security

Please report vulnerabilities privately through **Security → Report a vulnerability** on GitHub, not in a public issue.
Only the latest release gets fixes.

## What MultiTerm does on your machine

- It runs the shells you open, with your rights. Like any terminal, it is not a sandbox.
- It listens on a random port on `127.0.0.1` for status events and the `mt` command. Every request needs a random token
  that is new on each start and only handed to MultiTerm's own panes through their environment.
- Every program in a pane can therefore use `mt` to read and type into **all** panes. Only run programs in MultiTerm
  that you would trust in a normal terminal.
- It changes `~/.claude/settings.json` only when you switch on *Exact status through hooks*, and keeps a backup next to it.
- It has no telemetry and makes no network requests of its own. There is no automatic update.
