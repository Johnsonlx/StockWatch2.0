# Zielkonzept

## Leitidee

**Gespeichert werden nur Buchungen. Alles andere wird berechnet.** Bestand, Einstand, Gewinn und Rendite können dadurch nicht auseinanderlaufen. Jede Zahl lässt sich bis zur Buchung zurückverfolgen.

## Architektur

```
Browser (React)                       Supabase-Projekt
  Seiten                                Auth: Anmeldung
   └ gemeinsame Datenbasis (useDepot)   PostgreSQL: Buchungen, Regeln, Zugriffsschutz
      ├ Rechenkern src/core  <───────   Edge Function "market"
      └ Store-Schnittstelle  ───────>     ├ Yahoo Finance, Reserve Finnhub (nur USA)
                                          ├ Frankfurter (EZB-Referenzkurse)
                                          └ Zwischenspeicher in der Datenbank
```

## Entscheidungen

| Thema | Entscheidung | Begründung |
|---|---|---|
| Backend | Supabase bleibt, Aufbau neu | Anmeldung, Datenbank und Abgleich ohne eigenen Server. Die Regeln liegen als SQL-Datei vor und laufen auf jedem PostgreSQL. |
| Alternative | eigener Node-Server | verworfen: dauerhafte Wartung und Hosting ohne Mehrwert für eine Person |
| Oberfläche | React, TypeScript, Vite | verbreitet, typgeprüft, Ergebnis sind statische Dateien |
| Zahlen | Dezimalrechnung statt Gleitkomma | 0,1 + 0,2 muss 0,3 ergeben, sonst scheitern Komplettverkäufe |
| Rechenort | Browser, Schutzregeln zusätzlich in der Datenbank | testbar ohne Server; Überverkauf auch bei zwei Geräten unmöglich |
| Abgleich | alle 30 Sekunden und bei Rückkehr in die App prüfen, nur bei Änderungen neu laden | robuster als Echtzeit-Kanäle; Änderungskonflikte werden erkannt |
| Kurse | eigener Kursdienst | Schlüssel bleiben geheim, kein fremder Proxy, gemeinsamer Zwischenspeicher |
| Währung | EUR, Umrechnung je Buchungstag | realisierte Ergebnisse bleiben unverändert, wenn sich der Kurs später ändert |
| Diagramme | zwei eigene, kleine Diagramme | keine Bibliothek nötig |

## Bewusst weggelassen

Eigenständiges Chart-Modul, fünf Farbthemen (jetzt hell und dunkel), Marktzeiten-Anzeige (der Zeitpunkt des Kurses ist aussagekräftiger), Offline-Bearbeitung (Konfliktgefahr), Steuerberechnung.

## Priorisierung

1. Richtige Berechnung und Datensicherheit
2. Buchen, Depot, Auswertung
3. Watchlist, Altdatenübernahme, Sicherung
4. Erweiterungen 4.1 und 4.2: siehe [ERWEITERUNGEN](ERWEITERUNGEN.md)
5. Denkbar später: Sparpläne
