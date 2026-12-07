# Auftrag: Claude-Connector „IMH Notizbuch“ einrichten und testen

Bitte lies `CLAUDE.md`, `connector/README.md`, `connector/einrichten.sh` und `.github/workflows/connector.yml` im Repo IMH-Hannover/IMH-Notizbuch.
Der Connector ist fertig gebaut und getestet (`connector/`, MCP-Server für Cloud Run im Google-Cloud-Projekt `imh-notizbuch`, europe-west3).
Ziel: Er läuft echt, ist in claude.ai eingebunden, und ein Test mit einer echten Notiz klappt. Skill `sparen` beachten, Deutsch, knapp.

## Schritte
1. **Google Cloud (einmalig):** In der Cloud Console (Projekt `imh-notizbuch`) die Cloud Shell öffnen und ausführen:
   `curl -fsSL https://raw.githubusercontent.com/IMH-Hannover/IMH-Notizbuch/main/connector/einrichten.sh | bash`
   Das Skript schaltet APIs ein, legt Firestore, Dienstkonten, die GitHub-Anbindung (Workload Identity) und die Geheimnisse an.
   Mittendrin fragt es nach einem OAuth-Client: Unter APIs & Dienste → Anmeldedaten → „OAuth-Client-ID erstellen“, Typ Webanwendung, Name „Claude-Connector“,
   Weiterleitungs-URI genau wie vom Skript ausgegeben (`…/oauth/google-callback`). Client-ID und Schlüssel ins Skript einfügen.
   Meldet das Skript eine andere Projektnummer als 20846939388: in `.github/workflows/connector.yml` ersetzen und auf main pushen.
2. **Veröffentlichen:** GitHub → Actions → „Connector bereitstellen“ → Run workflow (oder `gh api -X POST repos/IMH-Hannover/IMH-Notizbuch/actions/workflows/connector.yml/dispatches -f ref=main`).
   Auf Erfolg prüfen; bei Fehlern Log lesen und beheben (Rechte, APIs, Projektnummer).
3. **Prüfen:** `https://notizbuch-connector-<Projektnummer>.europe-west3.run.app/.well-known/oauth-authorization-server` muss JSON liefern.
4. **claude.ai:** Einstellungen → Connectors → „Benutzerdefinierten Connector hinzufügen“, Name „IMH Notizbuch“, Adresse `…/mcp`.
   Für alle in der Organisation: Organisationseinstellungen → Connectors. Danach mit dem Google-Konto (@imh-hannover.de) verbinden.
5. **Echter Test:** `notizen_auflisten`, `notizen_suchen` (bekannter Begriff), `notiz_lesen` einer Notiz mit Mindmap, dann `mindmap_anlegen` als neue Notiz „Connector-Test“.
   Die App öffnen und prüfen: Notiz erscheint nach dem Sync, Vorschau und Suche stimmen. Testnotiz danach in der App löschen.
6. Ergebnis in `CLAUDE.md` unter „Offen“ nachtragen (erledigt bzw. was noch fehlt), auf main pushen.

## Regeln
- Nichts überschreiben, keine echten Notizen ändern außer der Testnotiz.
- Was nur der Nutzer klicken kann (Cloud Shell starten, OAuth-Client, Connector in claude.ai hinzufügen), Schritt für Schritt mit genauen Klickpfaden ansagen. Alles andere selbst erledigen.
- Mit Claude in Chrome oder Computer-Nutzung die Klicks möglichst selbst übernehmen, Geheimnisse aber nie in den Chat schreiben lassen.
