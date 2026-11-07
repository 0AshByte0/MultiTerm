# MultiTerm

Schlichtes Multi-Pane-Terminal für Windows (Electron + xterm.js + node-pty) – gebaut, um mehrere
Claude-Code-Sessions nebeneinander im Blick zu haben.

## Claude-Sessions
- **✳ Claude** in der Titelleiste (Ctrl+Shift+N): Ordner wählen oder aus „Zuletzt“, startet `claude` dort
  („fortsetzen“ = `claude --continue`). Sessions werden automatisch als Raster angeordnet (Ctrl+Shift+G).
- Jede Pane-Kopfzeile zeigt Titel, Projektordner und Status: blau pulsierend = arbeitet (mit Laufzeit),
  orange Raute = wartet auf dich (Freigabe), gelb = fertig, rot = beendet. Der Tab zeigt den Sammelstatus.
- **Sitzungs-Übersicht** (Ctrl+Shift+B): Seitenleiste mit allen Sessions, Klick springt hin. Ctrl+Shift+U springt
  zur nächsten wartenden Session. Die Leiste erscheint, sobald eine Claude-Session offen ist.
- Ist das Fenster nicht im Fokus: Taskleiste blinkt + Windows-Benachrichtigung (abschaltbar).
- **Exakter Status** (Einstellungen → Claude → Aktivieren): trägt `claude-hook.cjs` in `~/.claude/settings.json` ein
  (vorher Backup als `settings.json.multiterm-backup`, andere Hooks bleiben). Außerhalb von MultiTerm beendet sich der
  Hook sofort. Erkennt auch ein von Hand getipptes `claude`. Ohne Hooks wird der Status aus der Ausgabe geschätzt.
- Beim Neustart setzen Claude-Panes genau ihre Unterhaltung fort (`claude --resume <id>`, braucht die Hooks).
  Ohne Hooks: `--continue`, bzw. die Auswahl, wenn sich mehrere Panes einen Ordner teilen.
- Ctrl+V fügt auch Screenshots ein, Shift+Enter macht einen Zeilenumbruch.
- Offene Sessions fragen vor dem Schließen nach (abschaltbar).

## Allgemein

- Tabs + frei teilbare Panes (rechts/unten, Trenner ziehbar, Doppelklick = 50/50)
- Tabs per Ziehen sortieren; Panes an der Kopfzeile ziehen: auf eine andere Pane, einen Tab oder in die Titelleiste (neuer Tab)
- Befehlspalette (Ctrl+Shift+P), Designs Nacht / Graphit / Hell
- PowerShell, CMD, Git Bash, WSL (automatisch erkannt)
- Kopieren/Einfügen über die echte Windows-Zwischenablage: Ctrl+C (mit Auswahl), Ctrl+V,
  Ctrl+Shift+C/V, Rechtsklick (Kopieren/Einfügen oder Kontextmenü), optional beim Markieren kopieren
- Suche (Ctrl+Shift+F), Zoom (Ctrl+= / - / 0), Pane maximieren (Ctrl+Shift+Enter)
- Links mit Ctrl+Klick öffnen, Dateien per Drag&Drop als Pfad einfügen
- Tabs, Layouts und aktuelle Ordner werden alle 10 s gesichert und beim Start wiederhergestellt, auch nach einem Absturz
  (PowerShell, CMD und Git Bash melden ihren Ordner per OSC 9;9; nur das erste Fenster schreibt die Sitzung)

```bash
npm install
node node_modules/electron/install.js   # nur falls npm das Electron-Postinstall blockiert
npm start
npm run build-win                       # Installer nach dist/
```

Einstellungen/Sitzung: `%APPDATA%\multiterm\settings.json`, `session.json`.

Testmodus: `MULTITERM_USERDATA=<dir> MULTITERM_SCREENSHOT=<png> [MULTITERM_EVAL=<js>] [MULTITERM_KEYS='[["Ctrl","V"]]'] [MULTITERM_CLAUDE_SETTINGS=<json>] npx electron .`
(öffnet inaktiv auf dem zweiten Bildschirm; `MULTITERM_CLAUDE_SETTINGS` lenkt die Hook-Installation in eine Testdatei um)
