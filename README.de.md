# MultiTerm

**Ein Multi-Pane-Terminal für Windows und macOS, das mehrere Claude-Code-Sessions im Blick behält.**
Du siehst sofort, welche Session arbeitet, welche fertig ist und welche auf dich wartet.

[English](README.md) · [Download](https://github.com/0AshByte0/MultiTerm/releases/latest) · [Änderungen (englisch)](CHANGELOG.md)

![Vier Panes, links die Sitzungs-Übersicht](docs/screenshot.png)

<sub>Demo-Ordner, Status für das Bild gesetzt.</sub>

## Installieren

Die Datei für dein System aus dem [neuesten Release](https://github.com/0AshByte0/MultiTerm/releases/latest) laden.
Die Apps sind **nicht mit einem bezahlten Zertifikat signiert**, deshalb warnen beide Systeme beim ersten Start. Die
SHA-256-Prüfsummen stehen beim Release; alternativ selbst bauen, siehe unten.

**Windows** 10 (ab 1809) oder 11, 64 Bit: `MultiTerm-Setup-<version>.exe` starten. Warnt SmartScreen vor einem unbekannten
Herausgeber, *Weitere Informationen → Trotzdem ausführen* wählen.

**macOS** ab 13, Apple Silicon: `MultiTerm-<version>-mac-arm64.dmg` öffnen und MultiTerm in den Ordner „Programme“ ziehen.
macOS blockiert die App, weil sie nicht von Apple beglaubigt ist. Einmal im Terminal freigeben, nach jedem Update erneut:

```bash
xattr -dr com.apple.quarantine /Applications/MultiTerm.app
```

Das entfernt nur bei MultiTerm die Markierung „aus dem Internet geladen“ und überspringt dafür Apples Malware-Prüfung. Mach das
also nur mit einer Datei von dieser Seite. Ohne Befehl: einmal zu öffnen versuchen, dann *Systemeinstellungen → Datenschutz &
Sicherheit → Dennoch öffnen*.

Außerdem nützlich:

- [Claude Code](https://claude.com/claude-code) für die Claude-Funktionen. [Node.js](https://nodejs.org) im PATH für den exakten
  Status und den Befehl `mt`. Als normales Terminal läuft MultiTerm auch ohne beides.

Die Kürzel unten gelten für Windows. Auf macOS Cmd statt Ctrl; Ctrl+C geht dort immer an das Programm im Terminal.

## Claude-Sessions

- **✳ Claude** in der Titelleiste (Ctrl+Shift+N): Ordner wählen, `claude` startet dort. Sessions ordnen sich als Raster an.
- Jede Pane-Kopfzeile zeigt Titel, Ordner und Status: blau pulsierend = arbeitet (mit Laufzeit), orange Raute = wartet auf dich,
  gelb = fertig, rot = beendet. Der Tab zeigt den Sammelstatus.
- **Sitzungs-Übersicht** (Ctrl+Shift+B) mit allen Sessions. Ctrl+Shift+U springt zur nächsten wartenden.
- Ist das Fenster im Hintergrund, blinkt die Taskleiste (macOS: das Dock-Symbol hüpft) und eine Benachrichtigung sagt, welche Session dich braucht.
- **Exakter Status** (Einstellungen → Claude → Aktivieren) trägt einen kleinen Hook in `~/.claude/settings.json` ein. Ein Backup
  liegt als `settings.json.multiterm-backup` daneben, andere Hooks bleiben, außerhalb von MultiTerm beendet er sich sofort.
  Ohne Hook wird der Status aus der Ausgabe geschätzt. Vor dem Deinstallieren von MultiTerm dort wieder deaktivieren.
- Nach einem Neustart setzt jede Pane ihre eigene Unterhaltung fort (`claude --resume <id>`, braucht die Hooks; sonst `--continue`).

## Terminal

- Tabs und frei teilbare Panes für PowerShell, CMD, Git Bash und WSL bzw. zsh, bash und fish auf macOS, automatisch erkannt
- Kopieren und Einfügen über die echte Zwischenablage des Systems: Ctrl+C mit Auswahl, Ctrl+V, Rechtsklick
- Tabs per Ziehen sortieren, Panes an der Kopfzeile auf eine andere Pane, einen Tab oder die Titelleiste ziehen
- Befehlspalette (Ctrl+Shift+P), Suche (Ctrl+Shift+F), Zoom, drei Designs
- Tabs, Layout und Ordner werden laufend gesichert und sind nach Neustart oder Absturz wieder da

Alle Tastenkürzel stehen in den Einstellungen (Ctrl+,).

## Team-Tab: Claude und Codex zusammen

**✳ Claude → Team in Ordner starten…** öffnet einen Tab mit drei Panes: oben der Chef (Claude), darunter Claude Code und
[Codex](https://github.com/openai/codex). Du redest mit dem Chef, er verteilt die Aufgaben und führt die Ergebnisse zusammen.

- In einem Git-Repository bekommt jeder Mitarbeiter einen eigenen Worktree in `.multiterm/` und einen Branch `team/…`, beginnend
  beim letzten Commit. MultiTerm löscht sie nie: `git worktree remove <ordner>`, dann `git branch -d <branch>`. Ohne Repository
  teilen sich alle den Ordner.
- Freigaben bleiben immer bei dir. Eine Aufgabe hat höchstens 3 Runden, und nach 20 Nachrichten muss das Team dich fragen.
- Codex läuft mit dem Profil `~/.codex/multiterm.config.toml`, deine `config.toml` bleibt unverändert. Beim ersten Start fragt Codex,
  ob du den Hooks vertraust; ohne sie wird sein Status nur geschätzt.

## `mt`: Agenten steuern Panes

Jede Pane hat den Befehl `mt`. Damit kann ein Agent (oder du) andere Panes starten, ihnen schreiben, auf sie warten und ihren
Bildschirm lesen. Alle Befehle zeigt `mt help`, eine Übersicht steht in der [englischen README](README.md#mt-let-agents-control-panes).

Ist eine Kind-Pane fertig oder braucht sie eine Antwort, tippt MultiTerm eine kurze Meldung in die Claude-Session, die sie
gestartet hat, aber nie in eine Freigabe-Abfrage und nie, während du tippst. Das lässt sich abschalten.

Jedes Programm in einer Pane kann über `mt` alle Panes lesen und beschreiben, siehe [SECURITY.md](SECURITY.md).

## Selbst bauen

Braucht Node.js ab 22.12: `npm ci`, dann `npm start` oder `npm run build-win` bzw. auf einem Mac `npm run build-mac` (Ergebnis in `dist/`).
Einstellungen und Sitzung liegen in `%APPDATA%\multiterm`, auf macOS in `~/Library/Application Support/MultiTerm`.

## Lizenz

[MIT](LICENSE). MultiTerm ist ein unabhängiges Projekt ohne Verbindung zu Anthropic oder Ollama.
