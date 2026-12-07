# Claude-Connector „IMH Notizbuch“

Remote-MCP-Server auf Cloud Run (Projekt `imh-notizbuch`, europe-west3). Claude liest und ergänzt damit dieselben Dateien in Google Drive wie die App. Es gibt keinen zweiten Datenspeicher, Firestore enthält nur Anmeldedaten.

**Adresse:** `https://notizbuch-connector-<Projektnummer>.europe-west3.run.app/mcp`. `einrichten.sh` gibt sie aus.

## Werkzeuge
| Werkzeug | Zweck |
|---|---|
| `notizen_suchen` | Sucht in Titel, Ordner, Text, Mindmap-Knoten, erkannter Handschrift, Aufnahmen (Zusammenfassung und Abschrift) und Pipedrive-Deals. |
| `notizen_auflisten` | Zeigt die zuletzt geänderten Notizen, die Notizbücher und Ordner. |
| `notiz_lesen` | Gibt die Notiz als Text zurück, Mindmaps als Gliederung. Mit `seiten_als_bild` kommen die Vorschaubilder der Seiten mit. |
| `notiz_anlegen` | Legt getippten Text auf liniertem Papier an (Vorlage „Liniert (schmal)“). |
| `mindmap_anlegen` | Erzeugt eine Mindmap aus einer eingerückten Gliederung, als neue Notiz oder als Seite einer bestehenden. |
| `notiz_ergaenzen` | Hängt Text unter den vorhandenen Inhalt oder fügt eine Mindmap-Seite an. |
| `mindmap_aus_zusammenfassung` | Macht aus einer Gesprächszusammenfassung eine Mindmap-Seite. Die App hat dafür den gleichen Knopf „Als Mindmap“. |
| `aufgaben_aus_notiz` | Legt Aufgaben in IMH Chat an (Brücke `/notizbuch`) und setzt Aufgaben-Plaketten in die Notiz. |
| `notiz_an_chat_senden` | Schickt die PDF-Kopie der Notiz (Drive, appProperty `imhNote`) über die Brücke an einen Chat/eine Person; ist sie veraltet, legt es einen Auftrag `pdfSenden` an, den die App ausführt. |
| `pdf_importieren` | PDF/Bild aus Drive (oder base64 → Ordner „Eingang“) als Auftrag `importe` an die App; die App macht daraus eine beschreibbare Notiz. |

## Schreiben, ohne zu überschreiben
1. Die Datei wird frisch gelesen.
2. Neue Items oder Seiten werden nur angehängt.
3. Unmittelbar vor dem Hochladen wird die Version geprüft. Hat sie sich geändert, beginnt der Vorgang neu.
4. Nach dem Hochladen prüft der Connector, ob die neuen Items angekommen sind.

Hat die App gerade ungespeicherte Änderungen, führt sie beide Stände beim nächsten Sync per `merge3` zusammen. `tests/run_connector.js` prüft das.

## Was die App dafür nach Drive schreibt
- `_bibliothek.json`: Ordner und Übersicht, gab es schon. Neue Ordner trägt der Connector dort ein, die App übernimmt sie.
- `_suche.json` (neu): Suchtext je Notiz wie die Suche in der App, dazu die erkannte Handschrift je Seite.

## Anmeldung
- Wie IMH Chat: OAuth 2.1 mit dynamischer Registrierung und PKCE, Anmeldung über Google mit den Bereichen `openid email profile drive`.
- Nur Konten von @imh-hannover.de, @imh-finance.de und @fintera.de.
- Tokens liegen nur als Hash in Firestore, der Google-Refresh-Token ist AES-GCM-verschlüsselt.
- Geheimnisse im Secret Manager: `CONNECTOR_GOOGLE_CLIENT_ID`, `CONNECTOR_GOOGLE_CLIENT_SECRET`, `CONNECTOR_SCHLUESSEL`.

## Einrichtung (einmalig)
1. In der Cloud Console die Cloud Shell öffnen und `curl -fsSL https://raw.githubusercontent.com/IMH-Hannover/IMH-Notizbuch/main/connector/einrichten.sh | bash` ausführen. Das Skript fragt einmal nach dem OAuth-Client und sagt dabei genau, was zu klicken ist.
2. GitHub-Aktion „Connector bereitstellen“ veröffentlicht automatisch bei Änderungen unter `connector/` auf main. Manuell: Actions → Run workflow.
3. Einbinden in claude.ai unter Einstellungen → Connectors → Benutzerdefinierten Connector hinzufügen, Name „IMH Notizbuch“, Adresse wie oben. Für alle in der Organisation: Organisationseinstellungen → Connectors.

## Testen
- `cd connector && npm test`: OAuth und alle Werkzeuge über MCP mit nachgebautem Drive.
- `node tests/run_connector.js` aus einem Ordner außerhalb des Repos: Connector und App zusammen im Browser.
