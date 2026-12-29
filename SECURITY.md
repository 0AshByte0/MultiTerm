# Security

Please report vulnerabilities privately through **Security → Report a vulnerability** on GitHub, not in a public issue.
Only the latest release gets fixes.

## What MultiTerm does on your machine

- It runs the shells you open, with your rights. Like any terminal, it is not a sandbox.
- It listens on a random port on `127.0.0.1` for status events and the `mt` command. Every request needs a random token
  that is new on each start, differs for every pane and is only handed to that pane through its environment.
- Every program in a pane can therefore use `mt` to read and type into **all** panes. Only run programs in MultiTerm
  that you would trust in a normal terminal.
- Workers of a team tab only reach their own team with `mt` and can't open shells, so Codex can't leave its sandbox that way.
  Team members can't answer each other's approvals with `mt`. The chief is not limited to its team: Claude asks you before
  it uses `mt run`, `send` or `keys`, unless you allowed them.
- A team's Codex runs in its `workspace-write` sandbox **with network access**, because `mt` needs 127.0.0.1. Its commands can
  therefore reach the internet too. Starting a team writes `~/.codex/multiterm.config.toml`.
- It changes `~/.claude/settings.json` only when you switch on *Exact status through hooks*, and keeps a backup next to it.
- It has no telemetry and makes no network requests of its own. There is no automatic update.
