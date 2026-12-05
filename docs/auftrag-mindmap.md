# Auftrag: Mindmap im IMH Notizbuch

## Ziel
Neuer Seitentyp „Mindmap“ im Notizbuch – kein bemalbarer Hintergrund, sondern echte Knoten wie in SimpleMind.
Optimiert für Tablet mit S Pen (Hauptgerät, Galaxy Tab S10 Ultra) UND PC (Maus/Tastatur) – beides gleichwertig gut.

## Funktionen (erste Version)
- Zentrales Thema; Unterknoten per „+“ am Knoten; am PC zusätzlich Enter = Geschwisterknoten, Tab = Unterknoten. Verbindungslinien automatisch.
- **Knotentext wird mit dem Stift geschrieben und bleibt Handschrift** (keine automatische Umwandlung in Text – der Nutzer tippt am Tablet nie).
  Tippen am PC trotzdem möglich. Handschrift soll über die vorhandene Hintergrund-Texterkennung (`Ocr`) durchsuchbar sein.
  Knoten wachsen mit dem Geschriebenen.
- Anordnung automatisch (strahlenförmig oder Baum nach rechts) oder frei; Ziehen eines Knotens nimmt den ganzen Ast mit; Ast per Ziehen umhängen.
- Ast-Farben automatisch je Hauptast; Äste ein-/ausklappen.
- Querverbindungen (Pfeile zwischen beliebigen Knoten).
- Je Knoten: Notiz, Farbe, Symbol (✓ ! ? Stern), Bild/Foto.
- Wachsende Fläche, Zoomen/Verschieben wie im Editor; freies Zeichnen mit dem Stift auf der Fläche bleibt möglich.
- Einbindung: Sync mit Drive (bestehendes Datenmodell erweitern, Merge beachten), Suche über Knoten, PDF-Export,
  Export als Gliederung (Text zum Kopieren), Knoten → Aufgabe in IMH Chat (vorhandenes `openTaskDialog`).
- Bewusst NICHT in Version 1: Präsentationsmodus, Import von SimpleMind-Dateien, Mindmap aus Gesprächszusammenfassung (kommt direkt danach).

## Vorgehen
1. Zuerst **3 Designvorschläge** zeigen (Aussehen von Knoten, Linien, Farben, Bedienleiste; Tablet und PC), z. B. als Bilder/Screenshots von Entwürfen.
   Der Nutzer hat kein optisches Vorbild. Erst nach seiner Wahl bauen.
2. Bauen im bestehenden Code (`index.html`), nicht neu schreiben. `CLAUDE.md` und Skill `sparen` beachten.
3. Testen mit Playwright (siehe CLAUDE.md), je Ansicht (Tablet, PC) ein Screenshot. `sw.js`-VERSION hochzählen, committen, pushen.
