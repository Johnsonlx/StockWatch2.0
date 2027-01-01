# StockWatch 4

Private Anwendung zur Verwaltung, Beobachtung und Auswertung des eigenen Aktienportfolios.

- **Dashboard** und **Portfolio**: Wert, eingesetztes Kapital, nicht realisiertes und realisiertes Ergebnis, Dividenden, Verlauf, zeitgewichtete Rendite
- **Buchungen**: Käufe, Verkäufe, Dividenden, Aktiensplits mit Gebühren, Steuern und Fremdwährung
- **Trades**: Gewinnquote, Rendite, Profitfaktor, Haltedauer, Ergebnis je Monat, Jahr und Aktie, nachvollziehbare Rechnung je Verkauf
- **Marktvergleich**, Aufteilung nach Aktien, Währungen, Branche, Land und Anlageklasse, **Risikokennzahlen** (größter Rückgang, Schwankung, bester und schlechtester Monat), Tagesbewegungen, 30-Tage-Kurven
- **Dividenden** mit Rendite auf den Kaufwert, Vorschau auf zwölf Monate und Termine
- Orientierung zum **Sparer-Pauschbetrag** mit Verlusttöpfen und Teilfreistellung, druckbarer **Jahresbericht**
- **Zielgewichte** je Aktie mit Abweichung und Rechner für neue Einzahlungen, ohne Verkäufe
- **CSV-Import** von Banken und Brokern mit Vorschau und Doppelschutz
- **Kursalarme** per E-Mail, **Privatmodus**, Änderungsverlauf der Buchungen
- **Charts** für jede Aktie, auch ohne Kauf: im Chart auf einen Kurs klicken, Alarm wählen, später als Linie wiederfinden
- **Watchlist** mit Kauflimit und Notiz, Übernahme ins Depot
- **Sicherung**, Wiederherstellung, CSV-Export und Übernahme der Daten aus StockWatch 1 bis 3

## Schnellstart

```bash
npm ci
npm run dev        # ohne .env startet die Demo mit erfundenen Daten
```

Für den echten Betrieb: [docs/EINRICHTUNG.md](docs/EINRICHTUNG.md)

| Dokument | Inhalt |
|---|---|
| [ANALYSE](docs/ANALYSE.md) | Bestandsaufnahme und Fehler der Vorversion |
| [KONZEPT](docs/KONZEPT.md) | Architektur, Technikentscheidungen, Prioritäten |
| [ERWEITERUNGEN](docs/ERWEITERUNGEN.md) | Konzept, Datenbankänderungen, Kosten und Grenzen der Versionen 4.1 und 4.2 |
| [ABSCHLUSSBERICHT](docs/ABSCHLUSSBERICHT.md) | Ergebnis je Bereich, Schlüssel, offene Punkte |
| [EINRICHTUNG](docs/EINRICHTUNG.md) | Installation, Konfiguration, Veröffentlichung |
| [BERECHNUNG](docs/BERECHNUNG.md) | verbindliche Rechenregeln mit Beispielen |
| [TECHNIK](docs/TECHNIK.md) | Datenbank, Kursdienst, Sicherheit, Weiterentwicklung |
| [TESTBERICHT](docs/TESTBERICHT.md) | ausgeführte Tests, Ergebnisse, offene Prüfungen |
