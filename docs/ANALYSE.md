# Analyse der Vorversion

Untersucht wurden alle sechs Dateien (rund 10.300 Zeilen). Die Fehler in Abschnitt 2 wurden mit `tests/altsystem/nachweis.mjs` im echten Browser reproduziert.

## 1. Gesamtbewertung

**`stockwatch_beta.html`, das Ziel aller Navigationslinks, startet nicht.** `updateMarketBadge()` greift in Zeile 1853 auf das Element `fMktDot` zu, das im HTML fehlt. Das Skript bricht ab, bevor `init()` läuft. Die Seite zeigt dann „0 Positionen“, auch wenn ein Depot gespeichert ist. Das sieht wie ein Datenverlust aus, die Daten liegen aber noch im Browser. Knöpfe und Eingaben funktionieren nicht richtig. Nur `stockwatch.html`, `stockwatch_chart.html` und `stockwatch_trades.html` laden.

Eine Reparatur lohnt nicht. Der Kern des Problems ist die Datenhaltung: Das Altsystem speichert **Endwerte** (Gewinn, Durchschnittskurs) an drei Stellen gleichzeitig (`sw_p`, `sw_trades`, Cloud) und ändert sie unabhängig voneinander. Daraus folgen die meisten Fehler. Entscheidung: Neuentwicklung auf Basis eines Buchungsjournals.

## 2. Im Browser nachgewiesene Fehler

Für die Prüfung der Beta-Logik (Nr. 2 bis 10 und 17) wurden die zwei fehlenden Elemente im Test ergänzt.

| Nr. | Prüfung | richtig | Altsystem |
|---|---|---|---|
| 1 | stockwatch_beta.html zeigt ein gespeichertes Depot an (Positionen) | 1 | 0 |
| 2 | Verkauf löschen erhöht den Bestand | 20 | 24 |
| 3 | Kaufhistorie bleibt nach Komplettverkauf erhalten (Zahl der Käufe) | 2 | 0 |
| 4 | Verkauf auf mehr Stücke ändern, als vorhanden sind, wird abgelehnt (Bestand) | 16 | -79 |
| 5 | 100 USD ohne Wechselkurs werden nicht als 100 EUR gezählt | null | 100 |
| 6 | 2.600 Pence ergeben bei 1 GBP = 1,17 EUR 30,42 EUR (Kursquelle erreichbar) | 30.42 | 2600 |
| 7 | Lokales Depot bleibt bei erster Anmeldung mit leerer Cloud erhalten (Positionen) | 1 | 0 |
| 8 | Selbst gewählte Währung EUR bei US-Symbol bleibt erhalten | "EUR" | "USD" |
| 9 | JSON-Export enthält das Verkaufsprotokoll | true | false |
| 10 | Reset löscht auch das Verkaufsprotokoll in der Cloud (Tabellen) | ["sw_portfolio","sw_userdata"] | ["sw_portfolio"] |
| 11 | stockwatch.html: Einstand je Stück nach Verkauf und Nachkauf | 166.67 | 150 |
| 12 | Trade öffnen und unverändert speichern verändert den Gewinn nicht | 2000 | 1500 |
| 13 | Ergebnis 0 zählt nicht als Gewinn (Trefferquote) | 0 | 100 |
| 14 | 100 EUR + 110 USD (1 EUR = 1,10 USD) ergeben 200 EUR | 200 | 210 |
| 15 | Trade im Dashboard löschen entfernt ihn (verbleibende Trades) | 0 | 1 |
| 16 | Eingeschleuster Code aus Importdaten wird nicht ausgeführt | false | true |
| 17 | Fremde CORS-Proxys, die alle Abfragen mitlesen können | [] | ["api.allorigins.win","corsproxy.io"] |

### Ursachen

| Nr. | Ursache | Lösung in Version 4 |
|---|---|---|
| 1 | fehlendes HTML-Element, kein Test des Seitenstarts | Browsertests brechen bei jedem Konsolenfehler ab |
| 2 | `deleteSale` addiert Stücke zum Kauf **und** entfernt den Verkauf, der sie abzog | Bestand wird nie gespeichert, sondern aus Buchungen berechnet |
| 3 | Komplettverkauf löscht die Position samt Käufen | Verkaufte Positionen bleiben vollständig erhalten |
| 4 | Bearbeiten prüft den Bestand nicht | Prüfung im Formular und verbindlich in der Datenbank |
| 5, 6 | `toBase` rechnet ohne Kurs 1:1; bei Pence wird der GBP-Kurs nie angefordert | fehlender Kurs ergibt „kein Wert“ mit Hinweis; Pence werden an der Quelle umgerechnet |
| 7 | leere Cloud überschreibt lokale Daten ohne Rückfrage | nur eine Datenquelle: die Datenbank |
| 8 | Start setzt jedes Symbol ohne Punkt auf USD | Währung je Buchung wählbar |
| 9, 10 | Export und Reset kennen nur einen Teil der Daten | Sicherung und Löschen umfassen alles, getestet als Rundlauf |
| 11 | Durchschnitt über alle, auch verkaufte Stücke | FIFO-Lots |
| 12 | Portfolio rechnet FIFO, Dashboard Durchschnitt | ein Rechenkern für alle Seiten |
| 13 | `>= 0` gilt als Gewinn | Gewinn, Verlust und ausgeglichen getrennt |
| 14 | Summe über Währungen ohne Umrechnung | jede Buchung mit eigenem Tageskurs in EUR |
| 15 | Protokoll und Portfolio werden getrennt gelöscht | es gibt nur noch die Buchung |
| 16 | Daten werden ungeprüft als HTML eingesetzt | React gibt Daten als Text aus, im Browser getestet |
| 17 | Kursabruf über fremde Proxys | eigener Kursdienst |

## 3. Aus dem Quelltext abgeleitet, nicht einzeln nachgestellt

- **Kursabruf:** Der als Hauptweg gebaute Sammelabruf `v7/finance/quote` verlangt nach mehreren aktuellen Quellen eine Anmeldung (HTTP 401). Auch Währungskurse und Firmennamen nutzen nur diesen Weg. Damit greift dauerhaft der Notbehelf aus Fehler 5.
- **Historische Kurse über Finnhub** (`stock/candle`) sind im kostenlosen Tarif gesperrt; internationale Börsen ebenfalls.
- **Alte Kurse nach Aktiensplits:** Yahoo liefert rückwirkend angepasste Kurse. Das Altsystem trägt sie als damaligen Kaufkurs ein.
- **Realisierte Gewinne in EUR** nutzen den heutigen statt des damaligen Währungskurses.
- **Cloud-Abgleich:** Eigene Änderungen lösen ein komplettes Neuladen aus und verwerfen Kurse. Gleichzeitige Änderungen überschreiben sich. Ab 1.000 Positionen würden Daten fehlen.
- **Finnhub-Schlüssel** liegt offen im Browser und wird in die Cloud kopiert.
- **Marktzeiten:** Geprüft wird 8 bis 22 Uhr mit gesetzlichen Feiertagen. Xetra handelt aber an Tagen wie dem 3. Oktober oder Pfingstmontag. Beta, Chart und Trades verwenden drei verschiedene Regeln.
- **Zielkurs** muss über dem Einstand liegen; ein Ziel zur Verlustbegrenzung ist unmöglich.
- `stockwatch.html` und `stockwatch_beta.html` sind zu großen Teilen Kopien, fünf Farbthemen sind je Datei doppelt gepflegt.

## 4. Funktionsübersicht

1 = nachweislich korrekt, 2 = eingeschränkt, 3 = fehlerhaft, 4 = funktioniert nicht, 5 = nicht ausreichend geprüft

| Funktion | Datei | Kategorie |
|---|---|---|
| Start der Anwendung | beta | 4 |
| Start der Anwendung | stockwatch, chart, trades | 1 |
| Kauf und Nachkauf erfassen | stockwatch | 2 (Währung wird überschrieben) |
| Verkauf, Gewinnberechnung | stockwatch | 3 (Durchschnitt falsch) |
| Verkauf, Gewinnberechnung nach FIFO | beta | 2 (rechnet richtig, Seite startet nicht) |
| Verkauf bearbeiten, löschen | beta | 3 |
| Depotsumme bei Fremdwährung | stockwatch, beta | 3 |
| Kennzahlen des Trade-Dashboards | trades | 3 (Währungen, Quote) |
| Trade bearbeiten, löschen | trades | 3 |
| CSV-Export | trades | 5 |
| JSON-Export und -Import | stockwatch, beta | 2 (Verkaufsprotokoll fehlt) |
| Hard-Reset | beta | 3 |
| Cloud-Abgleich Portfolio | stockwatch, beta | 3 (Datenverlust möglich) |
| Echtzeit-Abgleich | stockwatch, beta | 5 (kein Projektzugang) |
| Aktuelle Kurse, Suche, Kurshistorie, Diagramm | alle | 5 (Kursquellen aus der Testumgebung nicht erreichbar) |
| Watchlist | chart | 2 (ohne Zielkurs und Notiz, vom Depot getrennt) |
| Farbthemen | alle | 1 (Quelltext) |

`stockwatch_chart.html` wurde nicht übernommen. Verlauf des Depots und Kursverlauf je Aktie mit Kauf- und Verkaufspunkten ersetzen es.
