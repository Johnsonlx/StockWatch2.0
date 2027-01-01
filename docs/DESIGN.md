# Design und Bedienung

Stand 2. Januar 2027, Version 5.16.

## Idee

Der Depotwert und sein Verlauf gehören zusammen. Sie stehen im Dashboard in einem blauen Hauptfeld. Aufbau und Gewichtung sind in allen drei Designs gleich, der Farbton passt jeweils zum Design. Alles andere bleibt ruhig: helle oder dunkle Flächen, feine Linien, Farbe nur mit Bedeutung.

## Farben

| Zweck | Hell | Alternativ | Dunkel |
|---|---|---|---|
| Hintergrund | `#eceae2` | `#ddd4ea` | `#242b36` |
| Hintergrund Dashboard | `#dbe5ea` | `#c5dfe4` | `#223042` |
| Karten | `#fbfaf5` | `#fcf8f1` | `#313a47` |
| Schrift | `#0f1c3b` | `#251b45` | `#f3eee0` |
| Zweite Schriftfarbe | `#47546b` | `#574d75` | `#c1cad6` |
| Akzent | `#22498f` | `#4f3a92` | `#a3d0f0` |
| Gewinn | `#08623f` | `#085a3c` | `#87dab0` |
| Verlust | `#a02c24` | `#9c2430` | `#f8b3ab` |
| Kurslinie | `#1f6fb5` | `#6a53b8` | `#64a9e0` |
| Kauflimit | `#0f8558` | `#0a7048` | `#3fae80` |
| Verkaufsziel | `#7a4fb5` | `#b8377f` | `#b29aef` |
| Hauptfeld im Dashboard | `#1b3460` | `#42367a` | `#324a6e` |

- **Hell:** warmes Papier statt fast Weiß, etwas dunkler als in 5.0.
- **Alternativ:** Creme, Wassergrün, Flieder und Violett nach der Vorlage colorhunt f2eae0/b4d3d9/bda6ce/9b8ec7. Ersetzt das graue „Mittel“ aus 5.1; wer es gewählt hatte, bekommt automatisch „Alternativ“.
- **Dunkel:** Anthrazit mit blauem Unterton und warmer Schrift, deutlich heller als das Nachtblau in 5.0.
- **Dashboard:** kühler Hintergrund neben dem wärmeren Rest, dazu ein blaues Hauptfeld. Tagesveränderung und Gesamtergebnis stehen auf eigenen Flächen.

Gewinne und Verluste tragen immer ein Vorzeichen, die Farbe ist nur Zusatz.

## Wo etwas geändert wird

| Was | Datei |
|---|---|
| Farben, Schriftgrößen, Abstände, Rundungen, Schatten, Dauer der Bewegungen | `src/theme.css` |
| Aussehen der Bausteine | `src/styles.css`, dort steht keine Themenfarbe |
| Navigation, neue Bereiche | Liste `NAV` in `src/ui/Shell.tsx`; Leiste, Reiter und „Mehr“ entstehen daraus |
| Design umschalten | `src/ui/theme.ts` |

## Navigation

Ab 1025 Pixel Breite steht links eine Leiste mit allen vierzehn Bereichen, für Admins fünfzehn. Darunter gibt es oben vier Reiter und „Mehr“. Die frühere Startseite ist geteilt: Das Dashboard zeigt das Wichtigste, das Portfolio alle Positionen und die Aufteilung.

## Texte (ab 5.15)

- Durchgehend „du“, kurze Sätze, aktive Verben. Knöpfe sagen, was passiert: „Angaben speichern“, „Split buchen“.
- Ein Name je Bereich: Menüpunkt, Unterreiter, Überschrift und Browser-Titel heißen gleich. Den Titel setzt `usePageTitle()`.
- Fehlermeldungen sagen, was nicht ging und was jetzt hilft. Der Betreiber heißt „der Betreiber“. Technische Namen stehen nur in Klammern oder dort, wo er sie braucht.
- Hilfe: Fragen und Antworten stehen in `src/core/faq.ts`. Jede Frage hat eine feste Adresse, zum Beispiel `#/hilfe/fifo`.
- Orientierung: Fehlermeldungen und Aufklappbereiche nach Nielsen Norman Group und GOV.UK Design System, Bedienflächen und Fokus nach WCAG 2.2.

## Kursalarme im Chart (ab 5.16)

Die Farbe zeigt die Richtung: Grün fällt auf die Grenze, Rot steigt auf die Grenze. Kauflimit und Verkaufsziel ohne Alarm behalten Grün und Violett, gestrichelt. Die Linienart zeigt den Status: durchgezogen aktiv, Strich-Punkt ausgelöst, grau gestrichelt pausiert, grau gepunktet ausgeschaltet. Pfeil und Wort im Schild sagen dasselbe ohne Farbe. Die Linie am Zeiger ist dünn und halb durchsichtig, damit die Kurve lesbar bleibt. Eine Linie in Arbeit trägt die Akzentfarbe.

## Breite Tabellen

Tabellen stehen in `<Scroll>` (`src/ui/Scroll.tsx`). Passt nicht alles auf den Bildschirm, läuft der rechte Rand weich aus, darunter steht ein Satz, und die Tabelle lässt sich mit der Tastatur verschieben.

## Umschalten

Drei Symbole für Hell, Alternativ und Dunkel stehen auf jeder Seite, das gewählte ist hinterlegt. In den Einstellungen gibt es zusätzlich „Wie das Gerät“, das zwischen Hell und Dunkel wechselt. Die Wahl wird im Browser gespeichert und gilt je Gerät. Sie wird vor dem ersten Bild gesetzt, damit die Seite nicht kurz falsch aufblitzt.

## Scrollen

- **Aktienreihe in den Charts** (`src/ui/Scroller.tsx`): schlanke Leiste unter der Reihe, nur wenn nicht alles hineinpasst. Beim Überfahren wird sie kräftiger. Man kann sie ziehen oder anklicken, die Reihe selbst mit der Maus ziehen oder am Handy wischen. Die gewählte Aktie rückt ins Bild.
- **Seite, Tabellen, Dialoge:** schmale, runde Leiste in der Farbe des Designs. Beim Überfahren wird sie breiter und nimmt die Akzentfarbe an. Firefox kennt nur die schmale Form ohne diesen Effekt.

## Bewegung

| Anlass | Was passiert | Dauer |
|---|---|---|
| Dashboard zum ersten Mal in einer Sitzung | Bereiche blenden nacheinander ein | 0,3 s |
| Seitenwechsel | kurzes Einblenden | 0,16 s |
| Wechsel des Designs | die Seite blendet als Ganzes über | 0,2 s |
| Dialog, Meldung, aufklappbare Bereiche | sanftes Öffnen | 0,2 s |
| Neuer Kurs, geänderter Betrag | Betrag wird kurz hinterlegt | 0,9 s |
| Laden | Platzhalter mit ruhigem Wechsel der Helligkeit | bis die Daten da sind |

Bewusst weggelassen:

- **AOS**: Die Bibliothek hält Inhalte unsichtbar, bis man zu ihnen scrollt. Bei Finanzdaten wartet man dann auf Zahlen. CSS reicht für alles oben.
- **Bewegung in Charts und Tabellen**, damit der Wechsel zwischen Aktien sofort geht.
- **Ausblenden beim Schließen eines Dialogs**: Er verschwindet sofort, weil danach meist direkt weitergearbeitet wird.

Aufgeklappte Auswahllisten zeichnet das Betriebssystem, dort ist keine eigene Bewegung möglich. Ist im Gerät „Bewegung reduzieren“ eingeschaltet, entfallen alle Animationen.

## Schrift, Icons, Illustrationen

| Baustein | Lizenz | Grund |
|---|---|---|
| Hanken Grotesk | SIL Open Font License | Ziffern gleicher Breite, Beträge stehen sauber untereinander; wird mit ausgeliefert, kein Abruf bei Google |
| Lucide | ISC | ein einziger Linienstil. Font Awesome Free mischt gefüllte und umrandete Icons und hat viele Linien-Icons nur kostenpflichtig |

Illustrationen von unDraw sind nicht eingebaut. Außer im leeren Depot gäbe es keine Stelle, an der sie beim Verstehen helfen, dort genügt ein Icon.

## Hinweise des Geräts

„Ohne Internet“ nutzt dieselbe Fläche wie der Demo-Hinweis (`.demo-bar`), „Neue Version“ die ruhige Akzentfläche (`.update-bar`) und bleibt unten im Bild stehen. Im Druck fehlen beide.
