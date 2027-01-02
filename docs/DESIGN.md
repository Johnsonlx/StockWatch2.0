# Design und Bedienung

Stand 2. Januar 2027, Version 6.0.

## Idee

Grundlage ist der Entwurf „Kontor“ aus dem Design Lab: ruhige, runde Karten in Petrol und Messing, die Navigation waagerecht oben. Der Depotwert mit seinem Verlauf steht in einem petrolfarbenen Hauptfeld, die Kennzahlen daneben. Darüber fasst ein Satz das Ergebnis zusammen. Aus den beiden anderen Entwürfen stammen der Satz und das Lineal in der Watchlist (C) sowie die Monatstabelle und der Dividendenkalender (B).

Das frühere Design liegt im Zweig `archiv-5.15`, zusammen mit den Kursalarmen im Chart ist es Version 5.16.

## Farben

| Zweck | Hell | Alternativ | Dunkel |
|---|---|---|---|
| Hintergrund | `#e9eeec` | `#e6ebe0` | `#17211f` |
| Karten | `#fbfcfb` | `#f1f4ed` | `#22302d` |
| Schrift | `#0f211f` | `#141b13` | `#e9f0ee` |
| Zweite Schriftfarbe | `#4a5d59` | `#465244` | `#b0c0bb` |
| Akzent | `#0c5a5c` | `#2a35c9` | `#82d2c8` |
| Gewinn | `#086640` | `#08603a` | `#7edca9` |
| Verlust | `#a62d23` | `#a1281e` | `#ffaea2` |
| Kurslinie | `#0f6e70` | `#2a35c9` | `#6cc4c0` |
| Kauflimit | `#0f8558` | `#0f7d4c` | `#3fae80` |
| Verkaufsziel | `#7a4fb5` | `#a3307c` | `#b7a0f2` |
| Hauptfeld im Dashboard | `#0c4649` | wie Karten | `#17494a` |

- **Hell:** Petrol auf kühlem Hell, Messing als zweite Farbe.
- **Alternativ:** nach Entwurf C. Salbei und Ultramarin, Überschriften und große Beträge in Zeitungsschrift, eckige Flächen mit einer Linie oben statt runder Karten. Ersetzt das violette „Alternativ“ aus 5.2; wer es gewählt hatte, sieht automatisch das neue.
- **Dunkel:** tiefes Petrol, etwas heller als im Entwurf, damit Karten sich abheben.
- **Aufteilung:** `--q1` bis `--q6`, fünf Farben für die größten Anteile und Grau für den Rest. Der Name steht immer daneben.

Gewinne und Verluste tragen immer ein Vorzeichen, die Farbe ist nur Zusatz.

## Wo etwas geändert wird

| Was | Datei |
|---|---|
| Farben, Schriften, Größen, Abstände, Rundungen, Kartenlinien, Dauer der Bewegungen | `src/theme.css` |
| Aussehen der Bausteine | `src/styles.css`, dort steht keine Themenfarbe |
| Navigation, neue Bereiche | Liste `NAV` in `src/ui/Shell.tsx`; `at: 'bar'` heißt am PC oben und mobil unter „Mehr“, `at: 'more'` immer unter „Mehr“ |
| Design umschalten | `src/ui/theme.ts` |
| Satz auf dem Dashboard | `src/core/headline.ts` |

## Navigation

Ab 1025 Pixel Breite steht oben eine Leiste mit Dashboard, Portfolio, Charts, Watchlist, Kursalarme und „Mehr“. Darunter schweben vier Reiter und „Mehr“ am unteren Rand, erreichbar mit dem Daumen. Beim Tippen in ein Feld machen sie Platz für die Bildschirmtastatur. „Mehr“ zeigt alle übrigen Bereiche nach Gruppen. Unterbereiche einer Seite stehen als Reiter darüber (`src/ui/Subnav.tsx`).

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
| Instrument Sans (Hell, Dunkel) | SIL Open Font License | Ziffern gleicher Breite, Beträge stehen sauber untereinander; wird mit ausgeliefert, kein Abruf bei Google |
| Libre Franklin und Newsreader (Alternativ) | SIL Open Font License | Text und Zeitungsschrift für Überschriften; wird ebenso mit ausgeliefert |
| Lucide | ISC | ein einziger Linienstil. Font Awesome Free mischt gefüllte und umrandete Icons und hat viele Linien-Icons nur kostenpflichtig |

Illustrationen von unDraw sind nicht eingebaut. Außer im leeren Depot gäbe es keine Stelle, an der sie beim Verstehen helfen, dort genügt ein Icon.

## Hinweise des Geräts

„Ohne Internet“ nutzt dieselbe Fläche wie der Demo-Hinweis (`.demo-bar`), „Neue Version“ die ruhige Akzentfläche (`.update-bar`) und bleibt unten im Bild stehen. Im Druck fehlen beide.
