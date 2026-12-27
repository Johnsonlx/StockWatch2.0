# Design und Bedienung

Stand 27. Dezember 2026, Version 5.0.

## Idee

Der Depotwert und sein Verlauf gehören zusammen. Sie stehen im Dashboard in einem nachtblauen Hauptfeld, in beiden Designs gleich. Alles andere bleibt ruhig: helle oder dunkle Flächen, feine Linien, Farbe nur mit Bedeutung.

## Farben

| Zweck | Hell | Dunkel | Herkunft |
|---|---|---|---|
| Hintergrund | `#f5f6f1` Papier | `#080f26` Nacht | colorhunt 355872 und 010736, angepasst |
| Fläche | `#ffffff` | `#101b3e` | |
| Schrift | `#0e1b3d` | `#f6f0dc` Creme | colorhunt 010736 / fcf1d0 |
| Akzent | `#22498f` Tiefblau | `#9cd5ff` Himmelblau | colorhunt 22396f / 9cd5ff |
| Gewinn | `#0a6b47` | `#6adba8` | eigene Wahl |
| Verlust | `#a8322a` | `#ffa59b` | eigene Wahl |
| Kauflimit | `#0f8a5c` | `#2fa877` | |
| Verkaufsziel | `#7a4fb5` | `#a080ec` | Violett aus colorhunt 9b8ec7, kräftiger |

Nicht übernommen: die pastelligen Paletten `f2eae0…` und `fff9d2…` als Flächen. Als Hintergrund für Zahlen haben sie zu wenig Kontrast oder konkurrieren mit Grün und Rot.

Gewinne und Verluste tragen immer ein Vorzeichen, die Farbe ist nur Zusatz.

## Wo etwas geändert wird

| Was | Datei |
|---|---|
| Farben, Schriftgrößen, Abstände, Rundungen, Schatten, Dauer der Bewegungen | `src/theme.css` |
| Aussehen der Bausteine | `src/styles.css`, dort steht keine Themenfarbe |
| Navigation, neue Bereiche | Liste `NAV` in `src/ui/Shell.tsx`; Leiste, Reiter und „Mehr“ entstehen daraus |
| Hell und dunkel umschalten | `src/ui/theme.ts` |

## Navigation

Ab 1025 Pixel Breite steht links eine Leiste mit allen elf Bereichen. Darunter gibt es oben vier Reiter und „Mehr“. Die frühere Startseite ist geteilt: Das Dashboard zeigt das Wichtigste, das Portfolio alle Positionen und die Aufteilung.

## Hell und dunkel

Der Schalter mit Mond oder Sonne ist auf jeder Seite erreichbar. In den Einstellungen gibt es zusätzlich „Wie das Gerät“. Die Wahl wird im Browser gespeichert und gilt je Gerät. Sie wird vor dem ersten Bild gesetzt, damit die Seite nicht kurz falsch aufblitzt.

## Bewegung

| Anlass | Was passiert | Dauer |
|---|---|---|
| Dashboard zum ersten Mal in einer Sitzung | Bereiche blenden nacheinander ein | 0,3 s |
| Seitenwechsel | kurzes Einblenden | 0,16 s |
| Hell und dunkel | die Seite blendet als Ganzes über | 0,2 s |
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
