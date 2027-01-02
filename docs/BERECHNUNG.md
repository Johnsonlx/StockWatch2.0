# Berechnung

Umgesetzt in `src/core`, geprüft in `tests/unit`. Alle Ergebnisse in EUR.

## Reihenfolge

Nach Datum. Am selben Tag: Split, Kauf, Verkauf, Dividende; danach Uhrzeit und Eingabereihenfolge. Die Datenbank verwendet dieselbe Reihenfolge.

## Kaufwert und Gewinn (FIFO)

- Kosten = Stück × Kurs ÷ Umrechnungskurs + Gebühr
- Erlös = Stück × Kurs ÷ Umrechnungskurs − Gebühr
- Ein Verkauf verbraucht die ältesten Stücke zuerst, mit anteiliger Kaufgebühr
- Realisiertes Ergebnis = Erlös − Kaufwert der verbrauchten Stücke
- Nicht realisiertes Ergebnis = aktueller Wert − Kaufwert der übrigen Stücke
- Gesamtergebnis = realisiert + nicht realisiert + Dividenden (vor Steuern)
- Steuern werden gespeichert und angezeigt, verändern das Ergebnis aber nicht

- **Nachträge:** Alle Werte entstehen jedes Mal neu aus den Buchungen, in zeitlicher Reihenfolge. Es ist egal, wann eine Buchung eingegeben wurde. Ein nachgetragener Verkauf kann deshalb das Ergebnis späterer Verkäufe ändern; das Formular zeigt das vor dem Speichern an.
- **Verfügbare Stücke:** Bestand am Verkaufstag, abzüglich der Stücke, die spätere Verkäufe schon brauchen

**Beispiel** (automatisch getestet)

| Buchung | Rechnung |
|---|---|
| Kauf 10 × 100 €, Gebühr 10 € | Kaufwert 1.010 € |
| Kauf 10 × 150,50 € | Kaufwert 1.505 € |
| Verkauf 15 × 180 €, Gebühr 5 € | Erlös 2.695 €; Kaufwert 1.010 + 5 × 150,50 = 1.762,50 € |
| Ergebnis | realisiert **932,50 €**, Restbestand 5 Stück mit 752,50 € |

### Mehrere Depots

FIFO gilt je Depot. Beispiel: Kauf 10 zu 100 € in A, Kauf 10 zu 120 € in B, Verkauf 5 zu 150 € in B: 750 − 600 = 150 €. Über alle Depots gerechnet wären es 250 €. Mit nur einem Depot sind alle Ergebnisse unverändert.

Ein **Depotübertrag** ist eine Buchung mit zwei Depots. Er nimmt die ältesten Stücke mit Kaufdatum und Kaufwert mit und ist kein Verkauf. Im neuen Depot reihen sich die Stücke nach ihrem Kaufdatum ein. Reihenfolge am selben Tag: Split, Kauf, Übertrag, Verkauf, Dividende. Ob dein Broker dieselbe Reihenfolge verwendet, steht in seinen Abrechnungen; maßgeblich sind seine Werte.

Ein Aktiensplit gilt für die Stücke in allen Depots.

### Löschen einer Buchung

Vor dem Löschen wird das Journal einmal mit und einmal ohne die Buchung gerechnet. Beispiel: Kauf 10 zu 100 €, Kauf 10 zu 150 €, Verkauf 6 zu 180 € (Ergebnis 480 €), Verkauf 8 zu 200 € (4 aus dem ersten, 4 aus dem zweiten Kauf: 1.600 − 1.000 = 600 €). Ohne den ersten Verkauf stammen alle 8 Stück aus dem ersten Kauf: 1.600 − 800 = 800 €. Angezeigt werden Abweichungen ab einem halben Cent.

## Währung

Der Umrechnungskurs wird wie bei der EZB angegeben: Fremdwährung je 1 EUR. Vorgeschlagen wird der Referenzkurs des Buchungstags, am Wochenende der letzte davor. Er ist überschreibbar. Fehlt ein Kurs, wird nichts gerechnet und die Aktie als fehlend gemeldet. Der aktuelle Depotwert nutzt den letzten EZB-Kurs, nicht den Devisenkurs der Sekunde.

## Gewinn im Verlauf

Gewinn eines Tages = Depotwert am Abend + Abflüsse − Zuflüsse − Depotwert am Vortag. Die Kurve zeigt die Summe dieser Tage. Zuflüsse sind Käufe samt Gebühren, Abflüsse Verkäufe nach Gebühren und Dividenden; mit Verrechnungskonto sind es Ein- und Auszahlungen. Bei „Gesamt“ endet sie beim Gesamtergebnis, in anderen Zeiträumen beginnt sie bei 0. Beispiel: 10 Stück zu 100 € mit 5 € Gebühr ergeben −5 €, beim Kurs 110 € sind es +95 €, ein Nachkauf zu 110 € ändert daran nichts.

## Verlauf ohne Kurse

Liefert die Kursquelle für ein gehaltenes Papier keinen Verlauf, zählt an diesen Tagen dein letzter eigener Kauf- oder Verkaufskurs, nach einem Split umgerechnet. Das gilt nur, solange solche Papiere an dem Tag höchstens 5 % des Werts ausmachen, und steht unter dem Diagramm. Beispiel: 10 Aktien zu 110 € und ein Fondsanteil ohne Verlauf, gekauft für 7 €, ergeben 1.107 €. Bei größerem Anteil fehlt der Tag, darauf weist ein Hinweis über dem Diagramm hin. Am heutigen Tag gilt immer der aktuelle Kurs.

## Aktiensplit

Beim CSV-Import wird ein Split nur aus der Datei abgeleitet, wenn das Verhältnis eindeutig ist, und zur Prüfung angezeigt:

- Gratisaktien: (Bestand vorher + Zugang) ÷ Bestand vorher. Beispiel: (20 + 40) ÷ 20 = 3.
- Zusammenlegung mit neuer ISIN bei gleichem Unternehmen: Aus 286 alten werden 0,028 neue Stück. Broker schneiden ab, möglich sind also 9.862 bis 10.400 zu 1; verwendet wird die runde Zahl 10.000.
- Alles andere, etwa der Umtausch in ein anderes Unternehmen, wird erklärt und nicht gebucht.

Stücke × Verhältnis, Kaufwert unverändert. Historische Kurse werden auf die damals gehandelten Werte zurückgerechnet. Meldet die Kursquelle einen nicht gebuchten Split, ist die Aktie auf der Startseite markiert und ihr Ergebnis als vorläufig gekennzeichnet. Wer Stückzahl und Kurs schon nach dem Split eingetragen hat, bestätigt das einmal; der Verlauf vor dem Split bleibt dann ungenau.

## Rendite

- **Zeitgewichtet (TTWROR)** für Zeiträume: je Tag (Wert + Abflüsse) ÷ (Vortageswert + Zuflüsse), verkettet. Käufe gelten als Zufluss zu Tagesbeginn. Ein- und Auszahlungen verfälschen den Wert nicht.
- **Interner Zinsfuß** pro Jahr für das gesamte Depot, erst ab einem Jahr Laufzeit
- **Rendite eines Verkaufs** = Ergebnis ÷ Kaufwert
- **Gewinnquote** = Verkäufe mit Ergebnis über 0 ÷ alle Verkäufe. Jede Verkaufsbuchung ist ein Trade.
- **Profitfaktor** = Summe Gewinne ÷ Summe Verluste

### Risiko im gewählten Zeitraum

Grundlage ist allein die zeitgewichtete Rendite (`src/core/risk.ts`), nie der Depotwert. Einzahlungen, Käufe und Verkäufe verändern die Kennzahlen deshalb nicht. Wochenenden und Tage ohne Bestand zählen nicht mit, sonst sähe das Depot ruhiger aus, als es war.

- **Größter Rückgang** = tiefster Stand ÷ letzter Höchststand davor − 1. Beispiel: Hoch 1,20, Tief 0,90: 0,90 ÷ 1,20 − 1 = **−25 %**. Erholt ist er am ersten Tag, an dem der alte Höchststand wieder erreicht ist. Es zählen nur Höchststände im gewählten Zeitraum, samt dem Stand unmittelbar davor.
- **Schwankung pro Jahr** = Standardabweichung der Tagesrenditen (geteilt durch n − 1) × √252. Beispiel: 20 Tage abwechselnd +1 % und −1 %: √(20 × 0,01² ÷ 19) × √252 = **16,29 %**.
- **Bester und schlechtester Monat** = Rendite vom letzten Handelstag des Vormonats bis zum letzten des Monats, nur für volle Kalendermonate mit Bestand. Der laufende Monat zählt nicht.
- Unter 20 Handelstagen (Rückgang, Schwankung) oder zwei vollen Kalendermonaten (Monate) steht dort „noch nicht genug Daten“.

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

Anteil = Marktwert der Position in EUR ÷ Summe aller bewerteten Positionen, wahlweise nach Kaufwert. Die Währungsaufteilung nutzt dieselben Marktwerte und die Handelswährung des Kurses. Hinweise ab 15 % und 25 % je Aktie, 60 % für die drei größten (bei mehr als fünf Positionen) und 50 % für eine Fremdwährung. „So verteilt wie N gleich große“ ist der Kehrwert der Summe der quadrierten Anteile.

**Branche, Land und Anlageklasse:** Es gilt die eigene Angabe, sonst der Vorschlag der Quelle, sonst „nicht zugeordnet“. Bei ETFs steht für Branche und Land „ETF, gemischt“, bis etwas Eigenes gewählt ist. Das Land meint den Sitz des Unternehmens, nicht die Börse.

## Zielgewichte

Abweichung = Anteil − Ziel in Prozentpunkten. Gerechnet wird immer über alle Depots zusammen, ohne Guthaben auf dem Verrechnungskonto. Fehlt ein Kurs, wird nichts gerechnet.

**Neuen Betrag verteilen** (`src/core/targets.ts`), ohne Verkäufe: Soll = Ziel × (Bestand + Betrag), Lücke = Soll − Wert. Reicht der Betrag nicht für alle Lücken, werden alle um denselben Eurobetrag gekürzt; wer dabei auf null fällt, bekommt nichts. Damit ist die Summe der quadrierten Abstände zum Soll so klein wie möglich.

Beispiel: A 6.000 €, B 3.000 €, C 1.000 €, Ziele 50, 30 und 20 %, neuer Betrag 1.000 €. Soll 5.500, 3.300 und 2.200 €, Lücken 0, 300 und 1.200 €, zusammen 1.500 €. Beide werden um 250 € gekürzt: **B 50 €, C 950 €**.

- Nur ganze Stücke: erst abrunden, dann vom Übrigen jeweils das Stück, das dem Soll am meisten hilft. Im Beispiel mit Kursen von 40 € (B) und 300 € (C): 2 × 40 + 3 × 300 = 980 €, 20 € bleiben übrig.
- Aktien ohne Ziel bekommen nichts. Bleibt deshalb Geld übrig, wird es genannt und zählt beim Anteil „danach“ zur Summe.
- Gebühren sind nicht berücksichtigt. Das ist eine Rechenhilfe, keine Empfehlung.

## Tagesbewegungen

Vergleich mit dem Schlusskurs davor. Berücksichtigt werden nur offene Positionen mit frischem Kurs desselben Handelstags; ausgelassene werden mit Grund genannt.

## Satz auf dem Dashboard

Er nennt das Gesamtergebnis in ganzen Euro und die Aktie mit dem größten Beitrag (Kursgewinn, Verkäufe und Dividenden zusammen). Fehlt ein Kurs oder ein Aktiensplit, steht dort nur „Dein Depot im Überblick“. Sind Beträge ausgeblendet, erscheint der Kursgewinn auf den Kaufwert in ganzen Prozent.

## Monatstabelle

Zeitgewichtete Rendite vom letzten Kurstag des Vormonats bis zum letzten Kurstag des Monats, das Jahr ist daraus verkettet. Der erste und der laufende Monat sind unvollständig und gestrichelt umrandet. Ein Monat ohne Bestand bleibt leer.

## Jahrestief und Jahreshoch

Niedrigster und höchster Schlusskurs der letzten zwölf Monate auf heutigem Split-Stand, einschließlich des aktuellen Kurses. Reicht die Historie kein Jahr zurück, steht der erste Tag dabei.

## Kursalarme

- **Grenze:** Kaufalarm und Verkaufsalarm nutzen Kauflimit und Verkaufsziel der Aktie, die beiden anderen Arten haben einen eigenen Wert. Grenzen gelten einschließlich: „fällt auf oder unter“ löst auch beim genauen Treffer aus.
- **Status**, in dieser Reihenfolge: ausgeschaltet, ausgelöst, pausiert, sonst aktiv. Nur aktive Alarme werden geprüft.
- **Klick im Chart:** Der Kurs folgt aus der Achse, gerundet auf die gröbste Stufe von 1 oder 5 mal einer Zehnerpotenz, die höchstens einen Bildpunkt ausmacht. Bei Kursen ab 1 nie feiner als ein Cent.
- **Abstand** = Grenze ÷ aktueller Kurs − 1.
- **Aktiensplit:** Grenzen werden nicht umgerechnet. Gab es nach dem Anlegen einen Split, steht 90 Tage lang ein Hinweis am Alarm.
- **Kurz vor dem Ziel:** aktive Alarme nach dem Abstand, der kleinste zuerst. Ohne frischen Kurs in der Währung der Grenze fehlt ein Alarm in dieser Liste.
- **Ausschnitt beim Zoomen:** Die Veränderung vergleicht den ersten und den letzten sichtbaren Kurs, mindestens 10 Kurse bleiben im Bild.

## Marktvergleich

Depot: zeitgewichtete Rendite wie oben. Vergleichswert: Schlusskurse in EUR, Ausschüttungen am Ex-Tag wieder angelegt. Beide starten am Schlusskurs desselben Tages bei 0 %, der Unterschied steht in Prozentpunkten. Bei „Gesamt“ ist das der Schlusskurs des ersten Kauftags, deshalb kann die Zahl leicht von der Rendite oben auf der Startseite abweichen. Liegt der nächste Kurs des Vergleichswerts mehr als zehn Tage vor dem Start- oder Endtag, gibt es keine Zahl.

## Dividenden

- Netto = brutto − Gebühr − Steuer
- Dividende je Aktie = Bruttobetrag ÷ Stücke vor dem Ex-Tag (ohne bekannten Ex-Tag: vor dem Zahltag), auf heutigen Split-Stand umgerechnet
- Rendite auf Kaufwert = Dividenden je Aktie im letzten Jahr ÷ aktueller Kaufwert je Aktie
- Rendite am Kurs = Ausschüttungen des letzten Jahres laut Kursquelle ÷ aktueller Kurs; Werte über 25 % werden nicht angezeigt
- „Letztes Jahr“ = 350 Tage, ersatzweise die letzte Zahlung innerhalb von 400 Tagen. So zählen bei leicht verschobenen Terminen nicht zwei Jahreszahlungen.

### Vorschau auf zwölf Monate

Schätzung = Ausschüttungen der letzten 365 Tage je Aktie × heutiger Bestand ÷ heutiger Währungskurs, Termin ein Jahr später. Beispiel: 1,20 € am 4. Mai 2026, 10 Stück: rund **12 € um den 4. Mai 2027**.

- Fällt durch einen verschobenen Termin eine Zahlung zu viel in das Jahr, entfällt die älteste: Anzahl × mittlerer Abstand darf höchstens 365 Tage plus einen halben Abstand ergeben.
- Liefert die Kursquelle keine Ausschüttungen, gelten die eigenen Buchungen je dividendenberechtigter Aktie. Gibt es beides nicht, wird die Aktie als nicht enthalten genannt.
- Ex-Tage sind abgeleitet, nicht angekündigt. Quartalstermine stammen von Finnhub und sind keine Schätzung von StockWatch.

## Sparer-Pauschbetrag, Verlusttöpfe und Teilfreistellung (Orientierung)

Keine Steuerberechnung und keine Beratung. Regeln an amtlichen Quellen geprüft am 28.12.2026, je Jahr hinterlegt in `LAW` und `SOURCES` in `src/core/tax.ts`:

| Regel | Fundstelle |
|---|---|
| Pauschbetrag je Person: 801 € bis 2022, 1.000 € ab 2023; höchstens so hoch wie die Erträge nach Verlustverrechnung | § 20 Abs. 9 EStG |
| Verluste aus Aktien nur mit Gewinnen aus Aktien, Übertrag ins Folgejahr | § 20 Abs. 6 Satz 2 und 4 EStG |
| Diese Beschränkung ist verfassungswidrig, gilt bis zu einer Neuregelung weiter, längstens für Erträge bis Ende 2027 | BVerfG 17.11.2026, 2 BvL 3/21 |
| Verlusttopf und Verlustbescheinigung der Bank | § 43a Abs. 3 EStG |
| Teilfreistellung ab 2018: Aktienfonds 30 %, Mischfonds 15 %, Immobilienfonds 60 %, Auslands-Immobilienfonds 80 %; kürzt auch Verluste | §§ 20, 21 InvStG |

Ablauf je Jahr, über alle Depots zusammen:

1. **Aktien** = Gewinne − Verluste − Aktienverluste aus dem Vorjahr. Ein Minus bleibt im Aktientopf und geht ins nächste Jahr.
2. **Übriges** = Verkäufe von Fonds und Sonstigem + Dividenden + Zinsen + eigene Angabe − übrige Verluste aus dem Vorjahr. Bei Fonds zählt nur der Teil nach Teilfreistellung. Ein Minus mindert auch Aktiengewinne, der Rest geht ins nächste Jahr.
3. **Erfasste Erträge** = Summe, mindestens 0. Erst danach kommt der Pauschbetrag.

Beispiel: 2024 Aktienverlust 500 €, Dividende 300 €: Erträge **300 €**, Aktientopf 500 €. 2025 Aktiengewinn 200 €: Erträge **0 €**, Topf 300 €. 2026 Aktiengewinn 1.000 €: Erträge **700 €**, noch frei 300 €.

- Eigene Werte der Bank (ausgeschöpfter Betrag, Töpfe am Jahresende) haben Vorrang; der berechnete Wert steht daneben. Ein eingetragener Topf gilt auch für den Übertrag ins Folgejahr.
- Einordnung: eigene Angabe, sonst aus der Anlageklasse, ohne Angabe Aktie. Bei Fonds wird keine Teilfreistellung angenommen, bis die Fondsart gewählt ist. Kryptowährungen zählen nicht.
- Nicht berücksichtigt: Vorabpauschale, Quellensteuer, Aktien von vor 2009, Fonds von vor 2018, Töpfe je Bank.

## Jahresbericht

`src/core/report.ts` rechnet nichts neu, sondern fasst dieselben Verkäufe, Dividenden und Tageswerte zusammen wie die übrigen Seiten. Beginn = letzter Stand vor dem 1. Januar, Ende = letzter Stand im Jahr. Ergebnis im Jahr = Ende − Beginn − Zuflüsse + Abflüsse.

## Rundung

Gerechnet wird mit 34 Stellen, gerundet nur in der Anzeige. Abweichungen von wenigen Cent zur Bankabrechnung sind möglich, weil Banken je Buchung runden und eigene Devisenkurse verwenden. Dies ist keine Steuerberechnung.
