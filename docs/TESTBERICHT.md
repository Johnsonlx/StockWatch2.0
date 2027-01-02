# Testbericht

Stand 2. Januar 2027, Version 6.0, Umgebung: Linux, Node 22, PostgreSQL 16, Deno 2.9, Chromium. Dazu GitHub Actions mit Chromium, Firefox und WebKit.

## Ergebnis

| Testart | bestanden | fehlgeschlagen |
|---|---|---|
| Rechenkern, Import, Anbieterformate | 259 | 0 |
| Datenbank auf echtem PostgreSQL | 97 | 0 |
| Browser (Chromium) | 128 | 0 |
| **Summe** | **484** | **0** |

Der Browserlauf umfasst 123 verschiedene Tests. Fünf davon laufen zweimal, mit Desktop- und mit Smartphone-Profil. Das Tippen im Chart gibt es nur im Smartphone-Profil, in Firefox deshalb nicht. Eine echte Push-Nachricht zustellen kann im Test nur Chromium.

## Was echt war und was nicht

| Baustein | im Test |
|---|---|
| Anwendung, Rechenkern, Migration, Zugriffsregeln, Kursdienst | **echt**, unverändert ausgeliefert |
| PostgreSQL | **echt**, lokal |
| Supabase Auth und REST-Schnittstelle | **nachgebildet** (`tests/stack/server.ts`) |
| Yahoo, Finnhub, Frankfurter, Resend, Push-Dienst der Hersteller | **simuliert** |

## Nach Bereich

| Bereich | Status | Geprüft |
|---|---|---|
| Anwendung | erfolgreich getestet | Start, Navigation, keine Konsolenfehler während der Bedienungstests |
| Frontend | erfolgreich getestet | Formulare, Filter, Fehlermeldungen, Sicherung, Import |
| Backend (Kursdienst) | gegen simulierte Anbieter getestet | Abruf, Zwischenspeicher, Ausfall, Ablehnung ohne Anmeldung |
| Datenbank | erfolgreich getestet | Speichern, Laden, Regeln, 2.300 Buchungen vollständig, 5.000 Buchungen importiert |
| Portfolio | erfolgreich getestet | mehrere Käufe, Teil- und Komplettverkauf, Neukauf, Gebühren, Splits, 300 Zufallsläufe |
| Performance | erfolgreich getestet | realisiert, nicht realisiert, Dividenden, Rendite, Zinsfuß |
| API mit echten Anbietern | Format angesehen | Antworten von Yahoo und Frankfurter im Browser geprüft, automatische Tests laufen gegen Nachbildungen |
| Synchronisierung | gegen Nachbau getestet | zwei Geräte, Änderungskonflikt, gleichzeitiger Verkauf (20 Läufe), abgebrochene Verbindung |
| Sicherheit | erfolgreich getestet | fremde Daten unsichtbar, ohne Anmeldung kein Zugriff, Skript-Einschleusung in einer Notiz, keine Geheimnisse in der Auslieferung, `npm audit` ohne Fund |
| Depots, Konto, Sparpläne | erfolgreich getestet | nachgerechnete Beispiele, 300 Zufallsläufe mit einem Depot, Datenbankregeln, fremder Zugriff, gleichzeitiges Buchen, Sicherung in anderes Konto, Datenbank vor 5.5 |
| Risiko, Einordnung, Zielgewichte | erfolgreich getestet | nachgerechnete Beispiele, Einzahlung ohne Einfluss, eigene Angabe vor Vorschlag, 300 Zufallsläufe der Verteilung, Sicherung und Wiederherstellung, Datenbank und Kursdienst vor 5.6 |
| Steuer, Jahresbericht, Vorschau | erfolgreich getestet | nachgerechnete Beispiele zu Töpfen und Teilfreistellung, Vorrang der Bankwerte, gleiche Summen wie auf den Seiten, Druckansicht in drei Designs, Datenbank und Kursdienst vor 5.7 |
| Betrieb auf dem Gerät | erfolgreich getestet | ohne Internet, abgelaufene Anmeldung, Server weg, Rückkehr, neue Version, Abmelden, Push mit echter Verschlüsselung bis zum nachgebildeten Dienst, Ersatz per E-Mail, Fehlerprotokoll, Datenbank und Kursdienst vor 5.8 |
| Anmeldung in zwei Schritten | Sperre auf echtem PostgreSQL, Anmeldedienst nachgebildet | Einrichten, Abbrechen, falscher Code, zweites Gerät, schon angemeldetes anderes Gerät, Entfernen, direkter Zugriff ohne Code, Alarmlauf |
| Automatische Sicherung | erfolgreich getestet | echter Zeitplaner, gleicher Inhalt wie die Datei, höchstens acht, leeres Depot, Vorschau, Erinnerung |
| Mobile Ansicht | in Chromium getestet | 18 Bildschirmgrößen auf 11 Seiten, dazu 11 Größen in WebKit |
| Design | erfolgreich getestet | Kontrast aller Texte nach WCAG AA in allen drei Designs, Helligkeitsstufen, eigene Dashboard-Farbe je Design, Umschalten und Speichern, Folgen der Geräteeinstellung, Einblenden nur einmal, keine Animation bei „Bewegung reduzieren“, Chartwechsel im Mittel rund 50 ms |
| Design „Kontor“ (6.0) | erfolgreich getestet | 19 Seiten auf 18 Bildschirmgrößen ohne Überstand, Navigation überall erreichbar, Satz gleich der Kennzahl, Monate gegen die Jahresrendite, Lineal und Kalender nachgerechnet, Privatmodus ohne Beträge; axe-core auf 19 Ansichten in drei Designs am PC und mobil ohne Fund |
| Kursalarme im Chart (5.16) | erfolgreich getestet | angezeigter und übernommener Kurs gegen die Achse nachgerechnet, Gleichlauf von Linie und Eingabe, drei Alarme nach Seitenwechsel, Neuladen und auf einem zweiten Gerät, fremdes Konto leer, vier Status samt Versand, nur die richtige Richtung löst aus, kein doppelter Alarm, Zoom, Tippen am Smartphone, Ausfall der Historie, Datenbank vor 5.16; axe-core in drei Designs ohne Fund; 60 Bilder je Sekunde bei vierfach gebremstem Prozessor |
| Bedienung und Verständlichkeit (5.15) | erfolgreich getestet | jeder Knopf auf 16 Seiten am PC (143) und am Smartphone (154) bewirkt etwas, jeder Dialog schließt mit Escape und gibt den Fokus zurück, alle internen Links führen zu einer Seite mit eigenem Titel, Hilfe mit Suche und Tastatur auf 320 px, Hinweis bei breiten Tabellen, Vorlagen für die Mitteilung an alle. Automatische Prüfung mit axe-core (WCAG 2.2 AA) auf 19 Seiten in zwei Größen ohne Fund, von Hand gestartet |
| Adminbereich (5.14) | erfolgreich getestet, Anmeldedienst nachgebildet | jede der elf Funktionen ohne Adminrolle, ohne Code, mit altem Code und ohne Anmeldung abgelehnt; keine Selbstvergabe von Rechten; nur lesen, gesperrt, abgelaufen; Passwort setzen, Konto löschen samt aller Daten; Einladungslink; Impressum; drei Designs bis 320 px |
| Tester und Informationen (5.13) | erfolgreich getestet, Anmeldedienst nachgebildet | Einladungscode gültig, falsch, fehlend, abgelaufen, verbraucht und gleichzeitig benutzt, Codes für Nutzer unlesbar, vier Seiten ohne Anmeldung auf 320 px, Märkte in Punkten |
| Schutz der Seite (5.12) | erfolgreich getestet | eingeschleustes Skript, fremdes Skript und Senden an fremde Server werden gesperrt, 13 Bereiche ohne eigenen Verstoß, kein Start im fremden Rahmen, überall abmelden mit zwei Geräten, Mengengrenzen, Grenze im Kursdienst, ältere Datenbank |

## Beim Testen gefunden und behoben

1. `0.125` wurde als 125 gelesen
2. Der Plus-Knopf hatte auf dem Smartphone keinen Namen für Screenreader
3. „Alle verkaufen“ verschwand genau dann, wenn zu viele Stücke eingegeben waren
4. Fehlermeldungen lagen verdeckt hinter offenen Dialogen
5. Buchungsformular direkt nach dem Start geöffnet: Das Speichern konnte mit einer unverständlichen Meldung scheitern, weil das Depot noch nicht geladen war (5.8, gebucht wurde dabei nichts)
6. Ein Fondsanteil für 12,69 € ohne Kursverlauf ließ im Diagramm vier Jahre ausfallen (5.10)
7. Nach dem Schließen eines Dialogs ging der Fokus verloren, mit der Tastatur begann man wieder ganz oben (5.15)
8. Breite Tabellen waren am Smartphone abgeschnitten, ohne Hinweis auf weitere Spalten (5.15)
9. Beendete der Server eine Anmeldung, konnte der gespeicherte Depotstand auf dem Gerät liegen bleiben, obwohl die Anmeldeseite schon erschien (5.15, in WebKit aufgefallen, sichtbar war er nicht)
10. Ein Klick im Chart konnte um eine Stufe vom angezeigten Kurs abweichen, weil Browser Klicks auf ganze Bildpunkte runden (5.16, vor der Veröffentlichung behoben)
11. Der Balkenchart der Dividenden meldete in einem Jahr ohne Einträge Zeichenfehler, aufgefallen am 1. Januar 2027 (5.16)

Nach jeder Korrektur liefen die betroffenen Tests erneut, am Ende alle.

## Im echten Betrieb bestätigt

Vom Nutzer am 26. Dezember 2026 in seinem Supabase-Projekt: Anmeldung, erweiterte Datenbank, Kursdienst, Testmail über Resend, von Hand gestarteter Alarmlauf. Die Seite wird über GitHub Actions veröffentlicht.

Dabei gefunden: Supabase lehnt Änderungen ohne WHERE-Bedingung ab, der Lauf der Alarmprüfung wurde deshalb nicht vermerkt. Behoben, ein Test verhindert die Wiederholung.

## Nicht getestet

- Offline-Ansicht und Hinweis auf eine neue Version auf echten Geräten
- **Neuerungen aus 5.7 und 5.8 im echten Supabase-Projekt**, von 5.4 und 5.5 die automatische Sicherung, der QR-Code mit einer echten Authenticator-App
- **Vorschläge für das Land**: gegen einen nachgebildeten Finnhub-Dienst geprüft, nicht mit echtem Schlüssel. Branche und Wertpapierart wurden für einzelne Aktien und einen ETF an der echten Quelle angesehen.
- **Termine für Quartalszahlen**: Aufbau laut Dokumentation von Finnhub, nicht mit echtem Schlüssel geprüft. **Druck** nur als PDF aus Chromium, nicht am iPhone oder auf Papier.
- **Alarm mit echtem Kurs** von der Auslösung bis zur E-Mail und der Zeitplan an einem Werktag
- **Exportdateien echter Broker**: Scalable Capital und Trade Republic mit den Dateien des Nutzers geprüft, die Stückzahlen stimmen mit dem Depot überein. Die übrigen Profile beruhen auf veröffentlichten Kopfzeilen und selbst geschriebenen Beispielzeilen
- **Marktvergleich, Dividendenrendite und Tageskurse in der App mit echten Kursen**: Das Antwortformat der Quelle wurde angesehen und stimmt, die Anzeige nicht geprüft
- **Zwei echte Geräte** gegen das echte Projekt, Passwort zurücksetzen
- **Echte Smartphones und Safari unter iOS**: nur über WebKit angenähert. Screenreader.

## Geräte und Auflösungen (4.4, in 5.0 mit 11 Seiten wiederholt)

- **Chromium:** 18 Bildschirmgrößen von 280 × 653 bis 2560 × 1440, hoch und quer, je 10 Seiten mit langen Namen und großen Beträgen. Geprüft: alle fünf Reiter sichtbar und antippbar, auch am Seitenende, nichts ragt heraus, Dialog bedienbar.
- **WebKitGTK 2.52** (gleiche Technik wie Safari, nicht dasselbe Programm): 17 Bedienschritte vom Anlegen des Kontos bis zum Alarm, dazu 11 Bildschirmgrößen mit je 10 Seiten. Skript: `tests/webkit/pruefung.py`.

Dabei gefunden und behoben:

| Fehler | Wirkung |
|---|---|
| Bestätigungsmeldung in WebKit über die ganze Bildschirmhöhe | verdeckte nach jedem Speichern Seite und Reiter |
| Lange Namen und große Beträge verbreiterten die Startseite | Seite breiter als das Handy, unten festgepinnte Leiste konnte aus dem Bild rutschen |
| Hauptnavigation unten festgepinnt | abhängig von Browserleisten, Zoom und Tastatur. Jetzt im Seitenkopf. |
| Auswahl- und Datumsfelder in WebKit uneinheitlich | Farbe und Höhe angeglichen |

## Charts und Alarmprotokoll (4.3)

Geprüft: Suche nach Name und ISIN, acht Zeiträume bei nicht gekaufter Aktie ohne jede Speicherung, Wechsel, Watchlist und Kauf aus dem Chart, gleicher Umfang auf beiden Seiten, Alarm für fremde Aktie bei geschlossener Anwendung, Protokoll, Bearbeiten, Aufräumen, fehlende Kursdaten, ungültiges Symbol.

## Abnahme der zehn Erweiterungen

| Funktion | Umgesetzt | Automatisch geprüft | Mit echten Daten offen |
|---|---|---|---|
| Depot-Aufteilung | ja | Gewichtung, Umrechnung, fehlende Kurse, Schwellen | nein, rechnet mit vorhandenen Werten |
| Startseite | ja | Kennzahlen, Aufklappen, 320 bis 1280 Pixel | echte Smartphones |
| Tagesbewegungen | ja | Trennung, Sortierung, veraltete und alte Kurse ausgeschlossen | nein |
| Privatmodus | ja | Suche nach Beträgen in sechs Ansichten und im Formular | nein |
| Marktvergleich | ja | gleicher Start, Einzahlung ohne Einfluss, Dividenden, Währung, fehlende Daten | Anzeige mit echten Kursen |
| Dividenden | ja | Renditen, Teilverkauf, Split, Doppelschutz | Anzeige mit echten Kursen |
| Sparer-Pauschbetrag | ja | Verrechnung, Jahre, Überschreitung | nein |
| CSV-Import | ja | fünf Formate, Korrektur, Abwahl, Wiederholung, ungedeckter Verkauf | echte Exportdateien |
| Kursalarme | ja | einmalige Auslösung, erneutes Aktivieren, Mailausfall, veraltete Kurse | Alarm am Werktag |
| Mini-Kurven | ja | Zeitraum, fehlende Historie | nein |

## Geschwindigkeit (E2, 28. Dezember 2026)

Gemessen in Chromium, Mitte aus sieben Läufen, langsames Mobilnetz (1,6 MBit/s, 150 ms) und vierfach gebremster Prozessor, bis zur Anmeldeseite.

| | 5.7 | 5.8 |
|---|---|---|
| Programmdatei beim Start | 806 kB | 726 kB |
| Übertragen beim ersten Start | 290 kB | 268 kB |
| Erste Anzeige, erster Start | 1,8 s | 1,7 s |
| Bedienbar, erster Start | 2,2 s | 2,2 s |
| Bedienbar, jeder weitere Start | 0,5 s | 0,3 s |

Depot mit 5.000 Buchungen und 200 Aktien, ungebremst, Teststack: Dashboard nach 2,8 s, Portfolio 1,4 s, Trades 0,5 s, Jahresbericht 0,4 s, Buchungen 0,2 s.
