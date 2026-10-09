# MultiTerm

Schlichtes Multi-Pane-Terminal für Windows (Electron + xterm.js + node-pty).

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
