# Berechnung

Umgesetzt in `src/core`, geprüft in `tests/unit`. Alle Ergebnisse in EUR.

## Reihenfolge

Nach Datum. Am selben Tag: Split, Kauf, Verkauf, Dividende; danach Uhrzeit und Eingabereihenfolge. Die Datenbank verwendet dieselbe Reihenfolge.

## Einstand und Gewinn (FIFO)

- Kosten = Stück × Kurs ÷ Umrechnungskurs + Gebühr
- Erlös = Stück × Kurs ÷ Umrechnungskurs − Gebühr
- Ein Verkauf verbraucht die ältesten Stücke zuerst, mit anteiliger Kaufgebühr
- Realisiertes Ergebnis = Erlös − Einstand der verbrauchten Stücke
- Nicht realisiertes Ergebnis = aktueller Wert − Einstand der übrigen Stücke
- Gesamtergebnis = realisiert + nicht realisiert + Dividenden (vor Steuern)
- Steuern werden gespeichert und angezeigt, verändern das Ergebnis aber nicht

- **Nachträge:** Alle Werte entstehen jedes Mal neu aus den Buchungen, in zeitlicher Reihenfolge. Es ist egal, wann eine Buchung eingegeben wurde. Ein nachgetragener Verkauf kann deshalb das Ergebnis späterer Verkäufe ändern; das Formular zeigt das vor dem Speichern an.
- **Verfügbare Stücke:** Bestand am Verkaufstag, abzüglich der Stücke, die spätere Verkäufe schon brauchen

**Beispiel** (automatisch getestet)

| Buchung | Rechnung |
|---|---|
| Kauf 10 × 100 €, Gebühr 10 € | Einstand 1.010 € |
| Kauf 10 × 150,50 € | Einstand 1.505 € |
| Verkauf 15 × 180 €, Gebühr 5 € | Erlös 2.695 €; Einstand 1.010 + 5 × 150,50 = 1.762,50 € |
| Ergebnis | realisiert **932,50 €**, Restbestand 5 Stück mit 752,50 € |

### Mehrere Depots

FIFO gilt je Depot. Beispiel: Kauf 10 zu 100 € in A, Kauf 10 zu 120 € in B, Verkauf 5 zu 150 € in B: 750 − 600 = 150 €. Über alle Depots gerechnet wären es 250 €. Mit nur einem Depot sind alle Ergebnisse unverändert.

Ein **Depotübertrag** ist eine Buchung mit zwei Depots. Er nimmt die ältesten Stücke mit Kaufdatum und Einstand mit und ist kein Verkauf. Im neuen Depot reihen sich die Stücke nach ihrem Kaufdatum ein. Reihenfolge am selben Tag: Split, Kauf, Übertrag, Verkauf, Dividende. Ob dein Broker dieselbe Reihenfolge verwendet, steht in seinen Abrechnungen; maßgeblich sind seine Werte.

Ein Aktiensplit gilt für die Stücke in allen Depots.

### Löschen einer Buchung

Vor dem Löschen wird das Journal einmal mit und einmal ohne die Buchung gerechnet. Beispiel: Kauf 10 zu 100 €, Kauf 10 zu 150 €, Verkauf 6 zu 180 € (Ergebnis 480 €), Verkauf 8 zu 200 € (4 aus dem ersten, 4 aus dem zweiten Kauf: 1.600 − 1.000 = 600 €). Ohne den ersten Verkauf stammen alle 8 Stück aus dem ersten Kauf: 1.600 − 800 = 800 €. Angezeigt werden Abweichungen ab einem halben Cent.

## Währung

Der Umrechnungskurs wird wie bei der EZB angegeben: Fremdwährung je 1 EUR. Vorgeschlagen wird der Referenzkurs des Buchungstags, am Wochenende der letzte davor. Er ist überschreibbar. Fehlt ein Kurs, wird nichts gerechnet und die Aktie als fehlend gemeldet. Der aktuelle Depotwert nutzt den letzten EZB-Kurs, nicht den Devisenkurs der Sekunde.

## Aktiensplit

Stücke × Verhältnis, Einstand unverändert. Historische Kurse werden auf die damals gehandelten Werte zurückgerechnet. Meldet die Kursquelle einen nicht gebuchten Split, ist die Aktie auf der Startseite markiert und ihr Ergebnis als vorläufig gekennzeichnet. Wer Stückzahl und Kurs schon nach dem Split eingetragen hat, bestätigt das einmal; der Verlauf vor dem Split bleibt dann ungenau.

## Rendite

- **Zeitgewichtet (TTWROR)** für Zeiträume: je Tag (Wert + Abflüsse) ÷ (Vortageswert + Zuflüsse), verkettet. Käufe gelten als Zufluss zu Tagesbeginn. Ein- und Auszahlungen verfälschen den Wert nicht.
- **Interner Zinsfuß** pro Jahr für das gesamte Depot, erst ab einem Jahr Laufzeit
- **Rendite eines Verkaufs** = Ergebnis ÷ Einstand
- **Gewinnquote** = Verkäufe mit Ergebnis über 0 ÷ alle Verkäufe. Jede Verkaufsbuchung ist ein Trade.
- **Profitfaktor** = Summe Gewinne ÷ Summe Verluste

### Mit Verrechnungskonto

Das Konto gilt ab seinem Starttag. Ab dann gehört das Guthaben zum Depotwert und zum eingesetzten Kapital, und nur Ein- und Auszahlungen sind Geldzufluss. Käufe, Verkäufe, Dividenden, Zinsen, Gebühren und Steuern verschieben nur Geld innerhalb des Depots. Steuern mindern deshalb die Rendite, ohne Konto tun sie das nicht.

Beispiel: 2.000 € eingezahlt, davon 1.000 € investiert, der Kurs steigt um 20 %. Ohne Konto zählt nur das investierte Geld: 1.200 / 1.000 = **+20 %**. Mit Konto zählt auch das ungenutzte Guthaben: 2.200 / 2.000 = **+10 %**. Der Gewinn ist beide Male 200 €.

- Ein- und Auszahlungen desselben Tages heben sich auf, etwa beim Umbuchen zwischen zwei Depots.
- In der Ansicht eines einzelnen Depots ist ein Übertrag Zu- oder Abfluss zum Schlusskurs des Tages, über alle Depots ist er ohne Wirkung. Der interne Zinsfuß wird für ein Depot mit Überträgen nicht berechnet.
- Der Kontostand darf negativ sein. Ist das Depot dadurch insgesamt nichts mehr wert, zeigt StockWatch einen Hinweis statt einer erfundenen Rendite.
- Zinsen zählen vor Steuern zum Gesamtergebnis und zum Sparer-Pauschbetrag, wie Dividenden.

## Sparpläne

Stück = (Sparrate − Gebühr) × Umrechnungskurs / Kurs, auf sechs Nachkommastellen gerundet. Beispiel: (100 − 1,50) / 48 = 2,052083. Ausführungstag ist der erste Tag am oder nach dem Termin, für den es einen Kurs gibt. Deshalb braucht es keinen Feiertagskalender. Fehlt mehr als zehn Tage lang ein Kurs, macht StockWatch keinen Vorschlag. Der 31. wird in kürzeren Monaten zum letzten Tag des Monats.

## Aufteilung und Konzentration

Anteil = Marktwert der Position in EUR ÷ Summe aller bewerteten Positionen, wahlweise nach Einstand. Die Währungsaufteilung nutzt dieselben Marktwerte und die Handelswährung des Kurses. Hinweise ab 15 % und 25 % je Aktie, 60 % für die drei größten (bei mehr als fünf Positionen) und 50 % für eine Fremdwährung. „So verteilt wie N gleich große“ ist der Kehrwert der Summe der quadrierten Anteile.

## Tagesbewegungen

Vergleich mit dem Schlusskurs davor. Berücksichtigt werden nur offene Positionen mit frischem Kurs desselben Handelstags; ausgelassene werden mit Grund genannt.

## Marktvergleich

Depot: zeitgewichtete Rendite wie oben. Vergleichswert: Schlusskurse in EUR, Ausschüttungen am Ex-Tag wieder angelegt. Beide starten am Schlusskurs desselben Tages bei 0 %, der Unterschied steht in Prozentpunkten. Bei „Gesamt“ ist das der Schlusskurs des ersten Kauftags, deshalb kann die Zahl leicht von der Rendite oben auf der Startseite abweichen. Liegt der nächste Kurs des Vergleichswerts mehr als zehn Tage vor dem Start- oder Endtag, gibt es keine Zahl.

## Dividenden

- Netto = brutto − Gebühr − Steuer
- Dividende je Aktie = Bruttobetrag ÷ Stücke vor dem Ex-Tag (ohne bekannten Ex-Tag: vor dem Zahltag), auf heutigen Split-Stand umgerechnet
- Rendite auf Einstand = Dividenden je Aktie im letzten Jahr ÷ aktueller Einstand je Aktie
- Rendite am Kurs = Ausschüttungen des letzten Jahres laut Kursquelle ÷ aktueller Kurs; Werte über 25 % werden nicht angezeigt
- „Letztes Jahr“ = 350 Tage, ersatzweise die letzte Zahlung innerhalb von 400 Tagen. So zählen bei leicht verschobenen Terminen nicht zwei Jahreszahlungen.

## Sparer-Pauschbetrag (Orientierung)

Erfasste Erträge = max(0, Verkaufsgewinne − Verkaufsverluste) + Dividenden brutto + eigene Angabe zu weiteren Erträgen. Ein Verlustüberhang mindert Dividenden nicht. Teilfreistellung, Vorabpauschale, Verlusttöpfe und Quellensteuer sind nicht berücksichtigt.

## Rundung

Gerechnet wird mit 34 Stellen, gerundet nur in der Anzeige. Abweichungen von wenigen Cent zur Bankabrechnung sind möglich, weil Banken je Buchung runden und eigene Devisenkurse verwenden. Dies ist keine Steuerberechnung.
