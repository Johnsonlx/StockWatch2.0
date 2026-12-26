# Technik

## Projektstruktur

```
src/core/       Rechenkern ohne Oberfläche und Netzwerk
src/data/       Store-Schnittstelle, Supabase- und Demo-Anbindung, gemeinsame Datenbasis
src/ui/         Bausteine, Buchungsformular, Diagramme
src/pages/      Seiten
supabase/       Migration, Kursdienst, Konfiguration
tests/unit      Rechenregeln, Import, Anbieterformate
tests/db        Datenbankregeln auf echtem PostgreSQL
tests/e2e       Bedienung im Browser
tests/stack     lokaler Nachbau der Supabase-Umgebung für die Browsertests
tests/altsystem Nachweis der Altfehler
tools/          Sicherung der Altdaten
```

## Datenbank

| Tabelle | Zweck |
|---|---|
| `securities` | Aktie je Konto: Symbol, Name, Währung, Watchlist, Verkaufsziel, Kauflimit, Notiz |
| `transactions` | Buchungsjournal: Art, Datum, Stück, Kurs, Betrag, Verhältnis, Währung, Umrechnungskurs, Gebühr, Steuer |
| `market_cache` | Zwischenspeicher des Kursdienstes, nur für den Server |

| Funktion | Zweck |
|---|---|
| `record_transaction` | Aktie und Buchung in einem Schritt; dieselbe Kennung bucht nie doppelt |
| `import_data` | Import ganz oder gar nicht, wiederholbar |
| `delete_all_data` | löscht die Daten des angemeldeten Kontos |
| `check_holdings` (Trigger) | Bestand darf an keinem Tag negativ werden |
| `lock_security` (Trigger) | verhindert gleichzeitigen Verkauf desselben Bestands |

## Kursdienst

`POST /functions/v1/market` mit Anmeldung, Aktionen `quotes`, `history`, `fx`, `search`.

| Anbieter | Verwendung | Zwischenspeicher | Hinweis |
|---|---|---|---|
| Yahoo Finance `v8/finance/chart` | Kurse, Historie, Splits | 60 s, 6 h | **inoffiziell**, kann ohne Ankündigung ausfallen; nur private Nutzung |
| Yahoo Finance `v1/finance/search` | Suche | 24 h | inoffiziell |
| Finnhub `quote` | Reserve für US-Aktien | 60 s | freiwillig, eigener Schlüssel |
| Frankfurter `v1` | EZB-Referenzkurse | 3 h | kostenlos, ohne Schlüssel, täglich |

Bei Ausfall wird der letzte bekannte Kurs geliefert und in der Oberfläche als veraltet gekennzeichnet. Ein anderer Anbieter lässt sich in `providers.ts` ergänzen, die Anwendung merkt davon nichts.

## Sicherheit

- Jede Zeile gehört einem Konto. Zugriffsregeln (Row Level Security) prüfen das in der Datenbank, nicht in der Oberfläche.
- Im Browser liegt nur der öffentliche Schlüssel. Geheime Schlüssel gibt es ausschließlich im Kursdienst.
- Der Kursdienst antwortet nur angemeldeten Nutzern und nimmt nur geprüfte Symbole an.
- Daten werden als Text ausgegeben, CSV-Felder gegen Formel-Einschleusung geschützt.
- Die Anmeldung wird wie bei Supabase üblich im Browserspeicher gehalten. Auf fremden Geräten abmelden.
- Daten sind verschlüsselt übertragen, für den Betreiber des Supabase-Projekts aber lesbar.

## Bekannte Einschränkungen

- Bearbeiten nur mit Internetverbindung
- Bezugsrechte, Abspaltungen, Fusionen und Depotüberträge werden nicht unterstützt
- Eine Aktie je Börsensymbol; dieselbe Aktie an zwei Börsen sind zwei Einträge
- Währungen ohne EZB-Kurs brauchen einen eigenen Umrechnungskurs beim Buchen und werden im Depotwert als fehlend gemeldet
- Kein Benutzerwechsel innerhalb eines Kontos, keine geteilten Depots

## Weiterentwicklung

```bash
npm test            # Rechenkern
npm run test:db     # benötigt PostgreSQL 14 oder neuer (initdb, pg_ctl)
npx playwright install chromium
npm run test:e2e    # benötigt zusätzlich PostgreSQL
npm run build:demo  # eine einzelne HTML-Datei mit erfundenen Daten
```

- Eine Rechenregel ändern: erst den Test in `tests/unit`, dann `src/core`. Bei der Buchungsreihenfolge auch `check_holdings` anpassen.
- Datenbank ändern: immer eine neue Datei in `supabase/migrations`, bestehende nie ändern.
- Neue Funktionen greifen über `useDepot()` auf die Daten zu, nie direkt auf Supabase.
