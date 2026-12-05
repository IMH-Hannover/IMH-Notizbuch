// MCP-Server (Streamable HTTP, zustandslos) mit den Werkzeugen des Notizbuch-Connectors.
"use strict";
const { z } = require("zod");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const W = require("./werkzeuge");

const LESEN = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const SCHREIBEN = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const EXTERN = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const s = z.string(), opt = (x) => x.optional();
const NOTIZ = s.describe("Notiz-ID (aus notizen_suchen/notizen_auflisten), Link …#n=<id> oder eindeutiger Titel");
const NB = s.describe("Notizbuch: „Persönlich“ (Standard) oder Name eines geteilten Notizbuchs");
const ORDNER = s.describe("Ordner(pfad) in der Bibliothek, z. B. „Kunden“ oder „Kunden / Müller“");
const GLIED = s.describe("Eingerückte Liste: erste Zeile = zentrales Thema, darunter „- Ast“, je Ebene 2 Leerzeichen tiefer „  - Unterpunkt“. Am Zeilenende optional ein Symbol ✓ ! ? ★, Notiz zum Knoten nach „ — Notiz: “. Beispiel: \"Projekt X\\n- Planung !\\n  - Termin — Notiz: Mo 10 Uhr\\n- Umsetzung\"");
const ANORD = z.enum(["beidseitig", "einseitig", "frei"]).describe("Anordnung der Äste: beidseitig (Standard), einseitig (alle rechts), frei");

const WERKZEUGE = [
  ["notizen_suchen", "Notizen suchen",
    "Durchsucht alle Notizbücher (persönlich und geteilt) wie die App: Titel, Ordner, getippter Text, Mindmap-Knoten, automatisch erkannte Handschrift, Abschriften und Zusammenfassungen von Aufnahmen, Pipedrive-Deals. Groß-/Kleinschreibung und Umlaute egal; alle Begriffe müssen vorkommen (sonst Teiltreffer). Liefert ID, Titel, Notizbuch, Ordner, Datum, Auszug und Link in die App.",
    { suche: s, notizbuch: opt(NB), ordner: opt(ORDNER), limit: opt(z.number().int().min(1).max(100)) }, LESEN, "suchen"],
  ["notizen_auflisten", "Notizen auflisten",
    "Zuletzt geänderte Notizen, optional nur ein Notizbuch oder Ordner; papierkorb: true zeigt den Papierkorb der App. Liefert außerdem alle Notizbücher und ihre Ordner.",
    { notizbuch: opt(NB), ordner: opt(ORDNER), limit: opt(z.number().int().min(1).max(200)), papierkorb: opt(z.boolean()) }, LESEN, "auflisten"],
  ["notiz_lesen", "Notiz lesen",
    "Liest eine Notiz als Text: je Seite getippter Text (☐/☑ = Aufgaben), Mindmaps als eingerückte Gliederung, erkannte Handschrift, dazu Zusammenfassungen der Aufnahmen (mit_abschrift: auch die Abschrift). Handschrift ohne Erkennung, Skizzen und PDF-Seiten mit seiten_als_bild als Bild lesen (höchstens 5 Seiten je Aufruf, seiten wählt z. B. \"2-4\").",
    { notiz: NOTIZ, seiten: opt(s.describe("z. B. \"1-3\" oder \"2,5\"")), mit_abschrift: opt(z.boolean()), seiten_als_bild: opt(z.boolean()) }, LESEN, "lesen"],
  ["notiz_anlegen", "Notiz anlegen",
    "Legt eine neue Notiz mit getipptem Text auf liniertem Papier an (Absätze durch Leerzeile, „# “ = fette Überschrift, „- “ = Aufzählung; lange Texte gehen auf weitere Seiten über). Ordner muss existieren, außer ordner_anlegen: true. Die App zeigt die Notiz nach der nächsten Synchronisierung.",
    { titel: s, text: s, notizbuch: opt(NB), ordner: opt(ORDNER), ordner_anlegen: opt(z.boolean()) }, SCHREIBEN, "anlegen"],
  ["mindmap_anlegen", "Mindmap anlegen",
    "Legt eine Mindmap an: als neue Notiz (titel, notizbuch, ordner) oder mit notiz als zusätzliche Seite einer bestehenden Notiz. Die Anordnung berechnet die App; Knoten lassen sich dort weiter bearbeiten und handschriftlich ergänzen.",
    { gliederung: GLIED, titel: opt(s.describe("Titel der neuen Notiz; Standard: zentrales Thema")), notiz: opt(NOTIZ), notizbuch: opt(NB), ordner: opt(ORDNER), ordner_anlegen: opt(z.boolean()), anordnung: opt(ANORD) }, SCHREIBEN, "mindmapAnlegen"],
  ["notiz_ergaenzen", "Notiz ergänzen",
    "Ergänzt eine bestehende Notiz, ohne etwas zu ändern oder zu löschen: text kommt als getippter Textblock unter den vorhandenen Inhalt der letzten Seite (neue_seite: true = auf eine neue Seite), gliederung als neue Mindmap-Seite. Gleichzeitige Änderungen in der App gehen nicht verloren.",
    { notiz: NOTIZ, text: opt(s), neue_seite: opt(z.boolean()), gliederung: opt(GLIED), anordnung: opt(ANORD) }, SCHREIBEN, "notizErgaenzen"],
  ["mindmap_aus_zusammenfassung", "Mindmap aus Gesprächszusammenfassung",
    "Macht aus der Zusammenfassung einer Aufnahme (Kernpunkte, To-dos, Entscheidungen, offene Fragen) eine Mindmap-Seite in derselben Notiz. aufnahme = Nummer wie in notiz_lesen (Standard: die letzte). Für eine frei gestaltete Mindmap stattdessen notiz_lesen und notiz_ergaenzen mit gliederung nutzen.",
    { notiz: NOTIZ, aufnahme: opt(z.number().int().min(1)) }, SCHREIBEN, "mindmapAusZusammenfassung"],
  ["aufgaben_aus_notiz", "Aufgaben aus Notiz an IMH Chat",
    "Legt offene Punkte einer Notiz als Aufgaben in IMH Chat an (wie „→ IMH Chat“ in der App) und setzt sie als Aufgaben-Plaketten auf die Notiz (plaketten: false lässt das weg). frist als JJJJ-MM-TT, zustaendig als Name oder E-Mail (Standard: ich). Vorher die Liste mit der Person abstimmen.",
    { notiz: NOTIZ, aufgaben: z.array(z.object({ titel: s, notizen: opt(s), frist: opt(s), zustaendig: opt(s), liste: opt(s) })).min(1).max(30), plaketten: opt(z.boolean()) }, EXTERN, "aufgabenAusNotiz"]
];

function erstelleServer(ctx) {
  const server = new McpServer({ name: "imh-notizbuch", title: "IMH Notizbuch", version: "1.0.0" }, {
    instructions: "IMH Notizbuch: handschriftliche und getippte Notizen, Mindmaps und Gesprächsaufnahmen der angemeldeten Person (Google Drive). Zuerst notizen_suchen oder notizen_auflisten, dann notiz_lesen. Handschrift, die nicht als Text vorliegt, mit seiten_als_bild selbst lesen, nie als unlesbar abtun. Schreiben ergänzt nur (nie überschreiben, nie löschen). Neue Inhalte erscheinen in der App nach der nächsten Synchronisierung. Links: https://imh-hannover.github.io/IMH-Notizbuch/#n=<id>."
  });
  for (const [name, title, description, inputSchema, annotations, fn] of WERKZEUGE) {
    server.registerTool(name, { title, description, inputSchema, annotations: { title, ...annotations } }, async (args) => {
      try {
        const r = await W.sitzung(ctx)[fn](args || {});
        if (r && Array.isArray(r.inhalt)) return { content: r.inhalt };
        return { content: [{ type: "text", text: JSON.stringify(r) }] };
      } catch (e) {
        const bekannt = e instanceof W.Fehler || e.nichtEingerichtet || e.anmelden || e.status;
        if (!bekannt) console.error("Werkzeug " + name, e);
        return { isError: true, content: [{ type: "text", text: bekannt ? e.message : "Fehler: " + (e.message || String(e)) }] };
      }
    });
  }
  return server;
}

module.exports = { erstelleServer, WERKZEUGE };
