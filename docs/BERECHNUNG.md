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

**Beispiel** (automatisch getestet)

| Buchung | Rechnung |
|---|---|
| Kauf 10 × 100 €, Gebühr 10 € | Einstand 1.010 € |
| Kauf 10 × 150,50 € | Einstand 1.505 € |
| Verkauf 15 × 180 €, Gebühr 5 € | Erlös 2.695 €; Einstand 1.010 + 5 × 150,50 = 1.762,50 € |
| Ergebnis | realisiert **932,50 €**, Restbestand 5 Stück mit 752,50 € |

## Währung

Der Umrechnungskurs wird wie bei der EZB angegeben: Fremdwährung je 1 EUR. Vorgeschlagen wird der Referenzkurs des Buchungstags, am Wochenende der letzte davor. Er ist überschreibbar. Fehlt ein Kurs, wird nichts gerechnet und die Aktie als fehlend gemeldet. Der aktuelle Depotwert nutzt den letzten EZB-Kurs, nicht den Devisenkurs der Sekunde.

## Aktiensplit

Stücke × Verhältnis, Einstand unverändert. Historische Kurse werden auf die damals gehandelten Werte zurückgerechnet. Meldet die Kursquelle einen nicht gebuchten Split, erscheint ein Hinweis.

## Rendite

- **Zeitgewichtet (TTWROR)** für Zeiträume: je Tag (Wert + Abflüsse) ÷ (Vortageswert + Zuflüsse), verkettet. Käufe gelten als Zufluss zu Tagesbeginn. Ein- und Auszahlungen verfälschen den Wert nicht.
- **Interner Zinsfuß** pro Jahr für das gesamte Depot, erst ab einem Jahr Laufzeit
- **Rendite eines Verkaufs** = Ergebnis ÷ Einstand
- **Gewinnquote** = Verkäufe mit Ergebnis über 0 ÷ alle Verkäufe. Jede Verkaufsbuchung ist ein Trade.
- **Profitfaktor** = Summe Gewinne ÷ Summe Verluste

## Rundung

Gerechnet wird mit 34 Stellen, gerundet nur in der Anzeige. Abweichungen von wenigen Cent zur Bankabrechnung sind möglich, weil Banken je Buchung runden und eigene Devisenkurse verwenden. Dies ist keine Steuerberechnung.
