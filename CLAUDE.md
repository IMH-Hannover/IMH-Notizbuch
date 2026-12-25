# CLAUDE.md – IMH Notizbuch

Handschriftliches Notizbuch (Samsung-Notes-artig) als PWA, Hauptgerät Galaxy Tab S10 Ultra mit S Pen, daneben PC.
Live: https://imh-hannover.github.io/IMH-Notizbuch/ (GitHub Pages, Push auf `main` = sofort live).

## Regeln
- Immer Deutsch, knapp, Ergebnis statt Ablauf. **Nie gendern.** Personen ohne bekannte Pronomen neutral umschreiben.
- Der Nutzer will nichts selbst machen: nicht „geht nicht“ sagen, sondern lösen. Zahlungsdaten nie per Automatisierung eingeben.
- Skill `sparen` (.claude/skills/sparen) beachten.
- Jede Änderung an `index.html`: `VERSION` in `sw.js` hochzählen (Format `JJJJ-MM-TT-n`), sonst kommt das Update nicht an.
- Commit-Nachrichten auf Deutsch. Keine Modell-IDs in Repo-Dateien.

## Aufbau
- `index.html`: die ganze App (~6800 Zeilen), CSS oben, JS als eine IIFE `(() => { "use strict"; … })();` → Interna sind NICHT auf `window`.
  Abschnitte per Suche nach `/* =====` bzw. `/* -----` finden, z. B. „Codierung“, „Zeichnen“, „Synchronisierung“, „Aufgaben → IMH Chat“,
  „Pipedrive“, „Google Cloud: Handschrifterkennung“, „Abschrift und Zusammenfassung“, „Auswahl (Lasso)“, „Eingabe“, „Render“.
- `sw.js` Offline/Updates · `android/` WebView-Hülle (Paket de.imh.notizbuch, `Native.*`-Brücke) · `vendor/pdfjs`.
- Datenmodell: Notiz `{id, title, folder, pages:[{id, tpl, h, paper, items}], au:[Aufnahmen], pd:[Pipedrive-Deals], crm:[CRM-Verknüpfungen]}`.
  Items im Speicher als Objekte, auf Platte als Strings (`encodeItem`/`decodeItem`): `t:0` Strich, `t:1` Form, `t:2` Text (`txt`, `task`, `box`, `hw`), `t:3` Bild.
  Seitenbreite `PW`; Koordinaten in Seiteneinheiten.
- IndexedDB-Stores: notes, meta (`metaOf`: Kachel-Daten, `ft` = Suchtext), folders, blobs, kv. Sync mit Google Drive (Ordner „IMH Notizbuch“), Drei-Wege-Merge `merge3`.
- Anmeldung: GIS-Token-Client (CLIENT_ID 20846939388-d280…) bzw. Android `Native.signIn`. Zusätzliche Bereiche über `Auth._request({scope, include_granted_scopes:true, …})`.
  OAuth-Zielgruppe „Intern“ (Workspace mit imh-hannover.de, imh-finance.de, fintera.de).

## Anbindungen
- **Google Cloud Projekt `imh-notizbuch`** (bezahltes Rechnungskonto): Vision (Handschrift, `Cloud`, `Ocr` für die Suche) und Vertex AI/Gemini (`Vx`, `Transcribe`: Abschrift + Zusammenfassung von Aufnahmen). Header `x-goog-user-project: imh-notizbuch`.
- **IMH Chat** (Repo IMH-Hannover-Team/IMH-Chat): Aufgaben über `POST https://imh-chat.web.app/notizbuch` (`ChatTasks`, Google-Token als Bearer). Plaketten `it.task = {id, l:"chat", due, done}`; alte `l` = Google-Tasks-Liste. PDF-Übergabe per postMessage (`sendToChat`).
- **IMH CRM** (`CRM`, `openCrmDeals`, Repo IMH-CRM, dort `docs/notizbuch.md`): „Deal“ verknüpft eine Notiz mit Deals; danach geht nach jeder Bearbeitung eine Kopie (PDF, Text, erkannter Text, Gesprächszusammenfassungen, nie Aufnahmen) per `POST …/crmNotizbuch` ans CRM. Nur eigene, ausdrücklich bestätigte Verknüpfungen (`crm:[{id, t, p, von, v, am, aus?, w?}]`, Gelöstes bleibt als Merker, `crmMerge`).
  Übertragen wird erst nach dem Abgleich mit Drive (Dateiversion = Fassung), beim Schließen oder nach 60 s Ruhe, nur bei geändertem Inhalt (`CRM.hash`). Bestätigt wird beim CRM (`verknuepfen`), die Notizdatei ist kein Beleg; Löschaufträge nur aus dem Dialog (kv `crmweg`). Stand je Gerät in kv `crmst`, Anzeige `#crmchip`. Freigabe `userinfo.email` je Gerät (`imh:crmid`). Knoten-Deal `crm:{id,t}` ist nur ein Verweis. Test: `tests/run_crm.js`.
- **Pipedrive** (nur noch mit `imh:dealziel` = `pd`, umschaltbar im Deal-Dialog; bis zur Umstellung) (`PD`, persönlicher API-Schlüssel je Gerät in localStorage `imh:pd`): Deal verknüpfen, PDF anhängen, Gesprächszusammenfassungen automatisch als Deal-Notiz (`pdSendSummaries`, gesendet in `tr.pd`).
- **Plaud-Rekorder** (Abschnitt „Audiodateien importieren & Plaud-Rekorder“): inoffizielle Plaud-Web-API, nur in der Android-Hülle (`Native.http`, ab Hüllen-Version 9, wegen CORS). Anmeldung per E-Mail-Code (`imh:plaud` in localStorage: api, ut, Workspace-Token wt), alle 5 Min. neue Aufnahmen → eigene Notiz mit `au.src = "plaud:<id>"`, Abschrift über `Transcribe`, danach Zusammenfassung auf die Seite (`audioNoteFill`). Audiodateien gehen außerdem über Datei-Import, Ziehen und Android-Teilen. Test: `tests/run_plaud.js`.
- To-dos entstehen nur per Lasso → Aufgabe (gezeichnete Kästchen sind abgeschaltet).
- **Claude-Connector** (`connector/`, MCP-Server auf Cloud Run in `imh-notizbuch`, Doku `connector/README.md`): liest/ergänzt dieselben Drive-Dateien, nie überschreiben.
  Datenformat dort in `connector/src/format.js` gespiegelt – bei Formatänderungen in index.html mitziehen. Die App schreibt dafür `_suche.json` je Notizbuch (`Sync.searchIndex`).
  Veröffentlichen: GitHub-Aktion „Connector bereitstellen“ (Push auf main unter `connector/`). Tests: `cd connector && npm test`, `tests/run_connector.js`.

## Synchronisierung (Ablauf)
- Start/Rückkehr/alle 45 s: `Sync.quiet` fragt die Drive-Änderungsliste ab (Merker `syncst` bleibt auf dem Gerät, beliebig alt), lädt Geändertes sofort und gleichzeitig (`pullMany`, 6 parallel) und zeigt es laufend an (`showSoon`). Erst danach der volle Lauf (`run`): zuerst alle Notizbücher holen, dann hochladen, PDF-Kopien, Suchindex.
- `meta.dr` = Drive-Stand je Notiz (`driveOf`): Listenvergleiche laufen darüber, ohne jede Notiz ganz zu lesen. Wer `notes` schreibt, muss `meta` über `metaOf` mitschreiben.
- Web-App: Zugang (max. 1 h) liegt in localStorage `imh:tok` (`Auth.keep/recall/drop`), damit nach Neustart ohne Klick synchronisiert wird (Freigabe des Nutzers, nur persönliche PCs).
- `syncLibrary(ids, sp, true)` liest nur; ein Ladefehler der Ordnerliste bricht ab, damit sie nie überschrieben wird.

## Gestaltung
- Wie IMH Finanzen: letzter CSS-Block „Gestaltung wie IMH Finanzen“ (Navy-Seitenleiste, goldene Kanten, Überschriften mit Gold-Balken `.sectitle`/`pageTitle`). Oberfläche Inter + Space Grotesk (`vendor/fonts`).
- Notizinhalt bleibt Manrope/Caveat (`--f-note`, `FONT`, `mmFont`), sonst verschieben sich bestehende Texte.

## Testen
Playwright (Chromium vorinstalliert). Kein lokaler Server nötig: die Tests liefern die Dateien über `ctx.route` aus und hängen an das Ende der IIFE ein
`Object.assign(window,{…})`, damit Interna erreichbar sind. Google Drive, GIS, Vision, Vertex, IMH Chat und Pipedrive sind nachgebaut (`tests/drivemock.js`).
Aufruf aus einem Arbeitsordner außerhalb des Repos (Screenshots landen im aktuellen Ordner): `node /home/user/imh-notizbuch/tests/run_chat.js`.
Funktionsprüfung quer durch die App: `tests/run_funktionen.js` (Gruppen uebersicht, editor, stift, dateien, sicherheit), Schnellstart der Synchronisierung: `tests/run_sync_schnell.js`.
Syntaxprüfung: größtes `<script>` aus index.html extrahieren und `node --check`.

## Mindmap
- Seitentyp `tpl:"mindmap"` (Vorlage „Mindmap“). Abschnitt „Mindmap (eigener Seitentyp)“, Zustand in `MMS` (`MM` ist mm pro Einheit!).
- Knoten `t:4` (auf Platte `"N"+JSON`, Handschrift im Knoten unter `k`), Querpfeil `t:5` (`"L"+JSON`). Anordnung wird aus dem Baum berechnet (`mmLayout`), Modus im Wurzelknoten (`l`: r/t/f).
- Knoten unveränderlich behandeln (`mmUpdate` → `replaceItems`), sonst greifen Rückgängig und Zusammenführen nicht. Tests: `tests/run_mindmap.js` (Tablet/PC), `tests/run_mindmap_handy.js` (Handy, KI nachgebaut).
- KI über `Vx` (Gemini): `mmIdeas` (Äste erweitern), `mmMake` (Mindmap aus Text/Foto). `mmToText` Handschrift → `tx`. Fokus `MMS.focus` (nur Ast, in `mmLayout`).
- Rahmen `bd:1` und Fazit-Klammer `sm` am Knoten (`N.bdB`/`N.smB` in `mmLayout`), Gliederung als Word (`mmDocx`) und Google Doc (`mmOutlineHtml` → Drive), Handgesten `mmGesture` (Kreis → Knoten, Linie → Pfeil/Ast).
- Aufgaben-Übersicht `mmTasksSheet` (mehrere Knoten → IMH Chat), Deal am Knoten `crm:{id,t}`, alt `pd:{id,t}` (`mmDealPop`, `mmPdPop`), Pfeil-Beschriftung `tx` am `L`-Item (`mmLinkEdit`, Treffer über `MMS.lp`), Präsentieren `mmShow`. Format in `connector/src/format.js` gespiegelt.

## Offen
- Connector läuft (https://notizbuch-connector-500521678983.europe-west3.run.app/mcp, Projektnummer 500521678983, Aufruf ohne Cloud-Run-Rechteprüfung wegen Domain-Richtlinie). In claude.ai bisher nur im Konto buchhaltung@ eingebunden; für alle: Organisationseinstellungen → Connectors.
- Connector ↔ PDF: `notiz_an_chat_senden` (PDF-Kopie aus Drive über die Brücke `/notizbuch` „senden“, sonst Auftrag `pdfSenden`) und `pdf_importieren` (Auftrag `importe`). Aufträge = `_auftrag_*.json` im Ordner „IMH Notizbuch“, ausgeführt von `Auftrag` in index.html (`JOB_VERSION` 4). Test: `tests/run_auftrag_claude.js`.

## Bereitstellung schnell halten (Vorgabe Jan Niewerth, 15.12.2026)

Gilt für alle IMH-Repositories und alle Bau-Chats.

1. **Nur Geändertes bereitstellen.** Es werden nur die Teile hochgeladen, deren Code (oder Abhängigkeiten/Einstellungen) sich seit der letzten erfolgreichen Bereitstellung geändert hat – z. B. nur die betroffenen Functions/Dienste statt aller. Bei Unsicherheit, was betroffen ist (gemeinsamer Code, Abhängigkeiten, Laufzeit-Einstellungen), wird alles bereitgestellt.
2. **Nachgelagerte Schritte nur für Neues und Geändertes, parallel.** Freischalten (Aufrufrechte) und Prüfungen nach der Bereitstellung laufen nur für neue und geänderte Teile und gleichzeitig statt nacheinander.

Die Sicherheitsprüfungen selbst entfallen nie (für alles Neue und Geänderte), und die Tests vor der Bereitstellung bleiben.
