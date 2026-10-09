# MultiTerm

Schlichtes Multi-Pane-Terminal für Windows (Electron + xterm.js + node-pty) – gebaut, um mehrere
Claude-Code-Sessions nebeneinander im Blick zu haben.

## Claude-Sessions
- **✳ Claude** in der Titelleiste (Ctrl+Shift+N): Ordner wählen oder aus „Zuletzt“, startet `claude` dort
  („fortsetzen“ = `claude --continue`). Sessions werden automatisch als Raster angeordnet (Ctrl+Shift+G).
- Jede Pane-Kopfzeile zeigt Titel, Projektordner und Status: blau pulsierend = arbeitet (mit Laufzeit),
  gelb = fertig/wartet auf dich (wenn du gerade woanders bist), rot = beendet. Der Tab zeigt den Sammelstatus.
- Ist das Fenster nicht im Fokus: Taskleiste blinkt + Windows-Benachrichtigung (abschaltbar).
- Status kommt aus der Ausgabe-Aktivität (Tippen/Resize ignoriert) plus Bell/OSC 9/777.
- Beim Neustart werden Claude-Panes mit `claude --continue` wiederhergestellt (`--resume`, wenn sich mehrere einen Ordner teilen).

## Allgemein

- Tabs + frei teilbare Panes (rechts/unten, Trenner ziehbar, Doppelklick = 50/50)
- PowerShell, CMD, Git Bash, WSL (automatisch erkannt)
- Kopieren/Einfügen über die echte Windows-Zwischenablage: Ctrl+C (mit Auswahl), Ctrl+V,
  Ctrl+Shift+C/V, Rechtsklick (Kopieren/Einfügen oder Kontextmenü), optional beim Markieren kopieren
- Suche (Ctrl+Shift+F), Zoom (Ctrl+= / - / 0), Pane maximieren (Ctrl+Shift+Enter)
- Links mit Ctrl+Klick öffnen, Dateien per Drag&Drop als Pfad einfügen
- Tabs/Layouts werden beim Start wiederhergestellt

```bash
npm install
node node_modules/electron/install.js   # nur falls npm das Electron-Postinstall blockiert
npm start
npm run build-win                       # Installer nach dist/
```

Einstellungen/Sitzung: `%APPDATA%\multiterm\settings.json`, `session.json`.

Testmodus: `MULTITERM_USERDATA=<dir> MULTITERM_SCREENSHOT=<png> [MULTITERM_EVAL=<js>] [MULTITERM_KEYS='[["Ctrl","V"]]'] npx electron .`
