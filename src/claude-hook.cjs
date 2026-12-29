// Hook for Claude Code and Codex (`claude-hook.cjs codex`, same event format): forwards session events to the
// MultiTerm pane they run in.
// Outside MultiTerm (no env vars) it exits immediately, so it is safe as a global hook.
// It never prints anything: that keeps it neutral for permission decisions.
const { MULTITERM_HOOK_PORT: port, MULTITERM_HOOK_TOKEN: token, MULTITERM_PANE_ID: pane } = process.env;
if (!port || !token || !pane) process.exit(0);

let body = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { body += d; });
process.stdin.on('end', () => {
  const req = require('http').request({
    host: '127.0.0.1', port, path: '/hook', method: 'POST', timeout: 800,
    headers: { 'content-type': 'application/json', 'x-multiterm-token': token, 'x-multiterm-pane': pane, 'x-multiterm-agent': process.argv[2] === 'codex' ? 'codex' : 'claude' },
  }, (res) => { res.resume(); res.on('end', () => process.exit(0)); });
  req.on('error', () => process.exit(0));
  req.on('timeout', () => process.exit(0));
  req.end(body);
});
