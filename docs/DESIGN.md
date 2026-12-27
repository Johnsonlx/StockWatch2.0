# Design und Bedienung

Stand 27. Dezember 2026, Version 5.1.

## Idee

Der Depotwert und sein Verlauf gehören zusammen. Sie stehen im Dashboard in einem blauen Hauptfeld. Aufbau und Gewichtung sind in allen drei Designs gleich, der Farbton passt jeweils zum Design. Alles andere bleibt ruhig: helle oder dunkle Flächen, feine Linien, Farbe nur mit Bedeutung.

## Farben

| Zweck | Hell | Mittel | Dunkel |
|---|---|---|---|
| Hintergrund | `#eceae2` | `#aaa9a5` | `#242b36` |
| Hintergrund Dashboard | `#dbe5ea` | `#9eabb1` | `#223042` |
| Karten | `#fbfaf5` | `#c9c8c3` | `#313a47` |
| Schrift | `#0f1c3b` | `#141b29` | `#f3eee0` |
| Zweite Schriftfarbe | `#47546b` | `#30394a` | `#c1cad6` |
| Akzent | `#22498f` | `#143566` | `#a3d0f0` |
| Gewinn | `#08623f` | `#053f29` | `#87dab0` |
| Verlust | `#a02c24` | `#74160f` | `#f8b3ab` |
| Kurslinie | `#1f6fb5` | `#185082` | `#64a9e0` |
| Kauflimit | `#0f8558` | `#08663f` | `#3fae80` |
| Verkaufsziel | `#7a4fb5` | `#5f3b96` | `#b29aef` |
| Hauptfeld im Dashboard | `#1b3460` | `#33455a` | `#324a6e` |

- **Hell:** warmes Papier statt fast Weiß, etwas dunkler als in 5.0.
- **Mittel:** Sandstein und Schiefer. Eigene Palette mit dunkler Schrift, keine Mischung der beiden anderen.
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

Ab 1025 Pixel Breite steht links eine Leiste mit allen elf Bereichen. Darunter gibt es oben vier Reiter und „Mehr“. Die frühere Startseite ist geteilt: Das Dashboard zeigt das Wichtigste, das Portfolio alle Positionen und die Aufteilung.

## Umschalten

Drei Symbole für Hell, Mittel und Dunkel stehen auf jeder Seite, das gewählte ist hinterlegt. In den Einstellungen gibt es zusätzlich „Wie das Gerät“, das zwischen Hell und Dunkel wechselt. Die Wahl wird im Browser gespeichert und gilt je Gerät. Sie wird vor dem ersten Bild gesetzt, damit die Seite nicht kurz falsch aufblitzt.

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
