# Changelog

## 0.3.1 – 2026-11-15
- `mt wait` direkt nach `mt run` wartet, bis der Befehl wirklich gelaufen ist (meldete vorher sofort „bereit“)
- Von Hand gestartetes Claude (ohne Hooks) wird beim ersten `mt`-Aufruf als Claude-Session erkannt und bekommt Meldungen der Kind-Panes
- Meldungen an die Eltern-Pane warten, solange dort ein Freigabe-Dialog offen ist (auch ohne Hooks)
- `mt read` klebt keine Zeilen mehr zusammen, die Claude Code bis zum Rand mit Leerzeichen auffüllt
- Ollama-Agenten bekommen ihren Arbeitsordner und „Windows-Pfade benutzen“ mit (schrieben vorher nach /tmp)

## 0.3.0 – 2026-11-15
- Neu: `mt`-Befehl in jeder Pane (ls, run, agent, send, keys, wait, read, kill): Agenten steuern andere Panes
- Neu: Ollama-Agent (Claude Code mit Ollama-Modell) im Claude-Menü und als `mt agent`, Modell in den Einstellungen
- Neu: Kind-Panes melden „fertig“ / „braucht Antwort“ an die Claude-Session, die sie gestartet hat
- Pane-Kopfzeile zeigt die Nummer und die Eltern-Pane (`#2 ↳ #1`)
- Agent-Panes kommen nach einem Neustart mit demselben Modell zurück

## 0.2.0 – 2026-11-07
- Exakter Claude-Status über Hooks, Sitzungs-Übersicht, Befehlspalette, Designs, Drag & Drop
