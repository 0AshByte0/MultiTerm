# MultiTerm

**Ein Multi-Pane-Terminal für Windows, das mehrere Claude-Code-Sessions im Blick behält.**
Du siehst sofort, welche Session arbeitet, welche fertig ist und welche auf dich wartet.

[English](README.md) · [Download](https://github.com/0AshByte0/MultiTerm/releases/latest) · [Änderungen (englisch)](CHANGELOG.md)

![Vier Panes, links die Sitzungs-Übersicht](docs/screenshot.png)

<sub>Demo-Ordner, Status für das Bild gesetzt.</sub>

## Installieren

`MultiTerm-Setup-<version>.exe` aus dem [neuesten Release](https://github.com/0AshByte0/MultiTerm/releases/latest) laden.

- Windows 10 (ab 1809) oder Windows 11, 64 Bit.
- Der Installer ist **nicht signiert**, deshalb warnt Windows SmartScreen vor einem unbekannten Herausgeber. Die SHA-256-Prüfsumme
  steht beim Release; alternativ selbst bauen, siehe unten.
- [Claude Code](https://claude.com/claude-code) für die Claude-Funktionen. [Node.js](https://nodejs.org) im PATH für den exakten
  Status und den Befehl `mt`. Als normales Terminal läuft MultiTerm auch ohne beides.

## Claude-Sessions

- **✳ Claude** in der Titelleiste (Ctrl+Shift+N): Ordner wählen, `claude` startet dort. Sessions ordnen sich als Raster an.
- Jede Pane-Kopfzeile zeigt Titel, Ordner und Status: blau pulsierend = arbeitet (mit Laufzeit), orange Raute = wartet auf dich,
  gelb = fertig, rot = beendet. Der Tab zeigt den Sammelstatus.
- **Sitzungs-Übersicht** (Ctrl+Shift+B) mit allen Sessions. Ctrl+Shift+U springt zur nächsten wartenden.
- Ist das Fenster im Hintergrund, blinkt die Taskleiste und eine Windows-Benachrichtigung sagt, welche Session dich braucht.
- **Exakter Status** (Einstellungen → Claude → Aktivieren) trägt einen kleinen Hook in `~/.claude/settings.json` ein. Ein Backup
  liegt als `settings.json.multiterm-backup` daneben, andere Hooks bleiben, außerhalb von MultiTerm beendet er sich sofort.
  Ohne Hook wird der Status aus der Ausgabe geschätzt. Vor dem Deinstallieren von MultiTerm dort wieder deaktivieren.
- Nach einem Neustart setzt jede Pane ihre eigene Unterhaltung fort (`claude --resume <id>`, braucht die Hooks; sonst `--continue`).

## Terminal

- Tabs und frei teilbare Panes für PowerShell, CMD, Git Bash und WSL, automatisch erkannt
- Kopieren und Einfügen über die echte Windows-Zwischenablage: Ctrl+C mit Auswahl, Ctrl+V, Rechtsklick
- Tabs per Ziehen sortieren, Panes an der Kopfzeile auf eine andere Pane, einen Tab oder die Titelleiste ziehen
- Befehlspalette (Ctrl+Shift+P), Suche (Ctrl+Shift+F), Zoom, drei Designs
- Tabs, Layout und Ordner werden laufend gesichert und sind nach Neustart oder Absturz wieder da

Alle Tastenkürzel stehen in den Einstellungen (Ctrl+,).

## `mt`: Agenten steuern Panes

Jede Pane hat den Befehl `mt`. Damit kann ein Agent (oder du) andere Panes starten, ihnen schreiben, auf sie warten und ihren
Bildschirm lesen. Alle Befehle zeigt `mt help`, eine Übersicht steht in der [englischen README](README.md#mt-let-agents-control-panes).

Ist eine Kind-Pane fertig oder braucht sie eine Antwort, tippt MultiTerm eine kurze Meldung in die Claude-Session, die sie
gestartet hat, aber nie in eine Freigabe-Abfrage und nie, während du tippst. Das lässt sich abschalten.

Jedes Programm in einer Pane kann über `mt` alle Panes lesen und beschreiben, siehe [SECURITY.md](SECURITY.md).

## Selbst bauen

Braucht Node.js ab 22.12: `npm ci`, dann `npm start` oder `npm run build-win` (Installer in `dist/`).
Einstellungen und Sitzung liegen in `%APPDATA%\multiterm`.

## Lizenz

[MIT](LICENSE). MultiTerm ist ein unabhängiges Projekt ohne Verbindung zu Anthropic oder Ollama.
