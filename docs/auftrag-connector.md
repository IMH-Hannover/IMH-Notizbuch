# Auftrag: Connector „IMH Notizbuch“ für Claude (MCP-Server)

## Ziel
Claude (Chat, Cowork, Claude Code) soll direkt mit dem IMH Notizbuch arbeiten können: Notizen finden, lesen, **neue Notizen und Mindmaps anlegen** und bestehende ergänzen.
Die Notizen bleiben, wo sie sind: als Dateien in Google Drive. Der Connector ist nur ein weiterer Zugang dazu, wie die App selbst. Es entsteht kein zweiter Datenspeicher.

## Vorbild und Rahmen
- Aufbau wie der vorhandene Connector von **IMH Chat** (Repo IMH-Hannover-Team/IMH-Chat): remote MCP-Server, Anmeldung mit dem Google-Konto der Person (OAuth, Zielgruppe „Intern“), alle Zugriffe mit genau ihren Drive-Rechten.
- Hosting im Google-Cloud-Projekt `imh-notizbuch` (bezahltes Rechnungskonto vorhanden), z. B. Cloud Run oder Cloud Functions. Header `x-goog-user-project: imh-notizbuch` für Vision.
- Neues Repo oder Unterordner `connector/` in IMH-Hannover/IMH-Notizbuch – im neuen Chat entscheiden und kurz begründen.
- `CLAUDE.md` und Skill `sparen` beachten. Deutsch, knapp.

## Datenformat (aus `index.html`, Abschnitte „Codierung“, „Google Drive“, „Synchronisierung“, „Mindmap“)
- Drive-Ordner „IMH Notizbuch“ (eigene Notizen), Unterordner „Bilder“ (`<id>.jpg`) und „Vorschau“. Geteilte Notizbücher: Ordner mit appProperty `imhSpace=1`, gleicher Aufbau.
- Je Notiz eine Datei `notiz_<id>.json` (appProperty `noteId`): `{v:3, id, title, folder, created, updated, pinned, pd, au, by, pages:[{id, tpl, h, paper, bg, items:[Strings]}]}`.
- Items als Strings, Format in `encodeItem`/`decodeItem`: Striche `q…`/`k…` (Delta-kodiert), Text `T{…}` (`txt`, `task`), Maß `M{…}`, Mindmap-Knoten `N{id,pa,o,sd,l,xy,c,s,n,im,f,tx,r,task,u,k:[Striche]}`, Querpfeil `L{a,b}`.
  Mindmap-Seite: `tpl:"mindmap"`, Wurzelknoten-ID `"r"+Seiten-ID`, Anordnung wird in der App berechnet – der Connector legt nur den Baum an (`pa`, `o`, `sd` ±1 für Hauptäste, Text in `tx`).
- Ordnerbaum der Bibliothek, Kachel-Metadaten und Handschrift-Erkennung (`Ocr`) liegen derzeit **nur lokal je Gerät** (IndexedDB). Klären, wie der Connector Ordnernamen und erkannte Handschrift bekommt (z. B. App schreibt Ordnerliste und OCR-Text mit nach Drive, oder Connector ruft Vision selbst auf).

## Werkzeuge (Version 1)
Lesen:
- `notizen_suchen` (Titel, getippter Text, Knotentext, erkannte Handschrift, Abschriften/Zusammenfassungen, Pipedrive-Deal), `notiz_lesen` (als lesbarer Text inkl. Mindmap als Gliederung), `notizen_auflisten` (zuletzt geändert, Ordner, Notizbuch).
Schreiben:
- `notiz_anlegen` (Titel, Ordner/Notizbuch, Text als getippte Textblöcke auf liniertem Papier),
- `mindmap_anlegen` (Titel + verschachtelte Gliederung → Mindmap-Seite mit Knoten, optional Symbole ✓ ! ? ★, Notiz je Knoten),
- `notiz_ergaenzen` (Textblock oder Mindmap-Seite an bestehende Notiz anhängen).
- Optional: `aufgaben_aus_notiz` (offene Punkte → IMH Chat, wie `openTaskDialog`).

## Wichtig beim Schreiben
- **Nie überschreiben:** Nur neue Items/Seiten hinzufügen. Vor dem Schreiben aktuelle Datei samt `version` lesen, ändern, mit Versionsprüfung zurückschreiben; bei Konflikt neu lesen. Die App führt per `merge3` (Mengen von Item-Strings) zusammen – neue Items von außen kommen dadurch sauber an.
- Neue Notiz: Datei `notiz_<id>.json` mit appProperty `noteId` in den richtigen Ordner; die App übernimmt sie beim nächsten Sync. Prüfen, dass Vorschau und Suche in der App funktionieren.
- `updated` setzen, `by` = E-Mail der Person.
- Keine Daten an Dritte, nur Google-APIs im Projekt `imh-notizbuch`.

## Danach direkt nutzen
Mindmap aus Gesprächszusammenfassung (Abschrift `au[].tr.sum`) erzeugen – das ist der offene Punkt aus `CLAUDE.md`. Klären, ob das besser in der App (Knopf in der Zusammenfassung) oder über den Connector läuft; gern beides.

## Vorgehen
1. Startcheck (Skill `sparen`), dann Architektur kurz vorschlagen (Hosting, Anmeldung, Repo) und auf Freigabe warten.
2. Bauen, mit nachgebautem Drive testen (`tests/drivemock.js` als Vorbild), dann echt mit einer Test-Notiz.
3. Einrichtung in claude.ai (Connector hinzufügen) so weit wie möglich selbst erledigen; was der Nutzer klicken muss, Schritt für Schritt.
