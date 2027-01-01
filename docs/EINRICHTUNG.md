# Einrichtung

Voraussetzung: Node.js ab 22.18 und ein Supabase-Projekt (das bisherige kann weiterverwendet werden).

> Diese Schritte wurden gegen einen lokalen Nachbau getestet, nicht gegen ein echtes Supabase-Projekt.

## 1. Datenbank anlegen

```bash
npm ci
npx supabase login
npx supabase link --project-ref DEIN-PROJEKT
npx supabase db push
```

Ohne Kommandozeile: Inhalt von `supabase/migrations/20261226120000_stockwatch.sql` im SQL-Editor ausführen. Die alten Tabellen `sw_portfolio` und `sw_userdata` bleiben unberührt.

Danach ebenso `supabase/migrations/20261226200000_erweiterungen.sql` ausführen. Zuletzt `supabase/migrations/20261226210000_verlauf.sql`. Danach `supabase/migrations/20261226220000_alarmprotokoll.sql`. Zum Schluss `supabase/migrations/20261228100000_sicherheit.sql`. Danach `supabase/migrations/20261228200000_depots.sql` und `supabase/migrations/20261228300000_einordnung.sql`, `supabase/migrations/20261228400000_steuer.sql`, `supabase/migrations/20261228500000_app.sql`, dann alle weiteren Dateien des Ordners in der Reihenfolge ihres Namens, zuletzt `supabase/migrations/20270102100000_alarmstatus.sql`. Alle legen nur Neues an und dürfen mehrfach laufen. Wird eine ältere Datei wiederholt, danach immer die neueste noch einmal ausführen.

## 2. Kursdienst bereitstellen

```bash
npx supabase functions deploy market
npx supabase secrets set FINNHUB_API_KEY=...                # freiwillig, Reserve und Land für US-Aktien
npx supabase secrets set ALLOWED_ORIGIN=https://deine-seite # empfohlen: nur Adresse, ohne Pfad
```

Ohne Kommandozeile: im Dashboard unter Edge Functions eine Funktion mit dem Namen `market` über den Editor anlegen, den Inhalt von `supabase/market-einfuegen.ts` einfügen, bereitstellen und danach „Verify JWT“ ausschalten. Die Datei fasst `providers.ts` und `index.ts` zusammen.

## 3. Anwendung starten

`.env.example` nach `.env` kopieren und Projektadresse sowie öffentlichen Schlüssel (`sb_publishable_…` oder `anon`) eintragen.

```bash
npm run dev      # Entwicklung
npm run build    # Ergebnis in dist/, auf jedem Webspace nutzbar
```

Das eigene Konto legst du in Supabase an: Authentication, Users, „Add user“. „Konto anlegen“ in der App erscheint nur mit `VITE_SIGNUP=1` und verlangt einen Einladungscode, siehe Abschnitt 10. Empfohlen in Supabase unter Authentication:

- **URL Configuration**: Adresse der Anwendung eintragen, sonst funktionieren Bestätigungs- und Passwortlinks nicht
- Ohne Tester: **neue Registrierungen abschalten** (Sign In / Providers, „Allow new users to sign up“ aus). Mit Testern: Abschnitt 10
- Mindestlänge für Passwörter auf 10 setzen

## 4. Veröffentlichen

Statische Dateien aus `dist/`, zum Beispiel über GitHub Pages. Der Ablauf `.github/workflows/veroeffentlichen.yml` ist vorbereitet, aber noch nicht ausgeführt worden. Er braucht die Variablen `VITE_SUPABASE_URL` und `VITE_SUPABASE_KEY`.

## 5. Prüfen nach der Einrichtung

- [ ] Kauf erfassen, auf einem zweiten Gerät anmelden, Buchung erscheint
- [ ] Kurs von `SAP.DE`, `AAPL` und einer Londoner Aktie mit dem Broker vergleichen
- [ ] Sicherung herunterladen

| Meldung | Ursache |
|---|---|
| „Die Datenbank ist noch nicht eingerichtet“ | Schritt 2 fehlt |
| „Der Kursdienst ist noch nicht eingerichtet“ | Schritt 3 fehlt |
| „Die Kursquelle ist gerade nicht erreichbar“ | Protokoll der Funktion `market` im Dashboard ansehen |
| Keine Verbindung, obwohl Internet da ist | Projekt im Dashboard pausiert, oder `ALLOWED_ORIGIN` passt nicht |

## 6. Kursalarme per E-Mail (freiwillig)

1. Bei resend.com ein Konto anlegen und einen API-Schlüssel erzeugen. Ohne eigene Domain sendet Resend nur an die Adresse dieses Kontos.
2. In Supabase unter Edge Functions, Secrets den Schlüssel als `RESEND_API_KEY` speichern.
3. In `supabase/alarme-einschalten.sql` die Projektkennung eintragen und die Datei im SQL-Editor ausführen.
4. In StockWatch unter Watchlist, Kursalarme die Adresse speichern und eine Testmail senden.

## 7. Anmeldung in zwei Schritten (freiwillig)

Einschalten: in StockWatch unter Einstellungen, „Code einrichten“. Den angezeigten Schlüssel im Passwortmanager aufbewahren und am besten gleich ein zweites Gerät einrichten.

**Handy verloren?** In dieser Reihenfolge:

1. Den Code vom zweiten eingerichteten Gerät nehmen.
2. Oder in einer neuen Authenticator-App einen Eintrag von Hand anlegen und den aufbewahrten Schlüssel eintragen. Sie zeigt dann dieselben Codes.
3. Fehlt beides: bei supabase.com anmelden, das Projekt öffnen, SQL Editor, folgenden Text einfügen, die eigene Adresse eintragen und auf Run klicken:

```sql
delete from auth.mfa_factors
where user_id = (select id from auth.users where email = 'DEINE-ADRESSE');
```

Danach reicht wieder das Passwort. Buchungen sind davon nicht betroffen. Anschließend den Code neu einrichten.

Wer in dein Supabase-Konto kommt, kann diesen Schutz abschalten. Schütze deshalb auch das Konto bei supabase.com mit einem Code.

## 8. Automatische Sicherung

Die Datei aus Schritt 1 richtet den Zeitplan mit ein und legt sofort die erste Sicherung an. Kontrollieren: in StockWatch unter Einstellungen, Sicherung.

Ausschalten: `select cron.unschedule('stockwatch-sicherung');`

## 9. App auf dem Startbildschirm und Push (freiwillig)

Voraussetzung: Die Datei `20261228500000_app.sql` ist im SQL-Editor ausgeführt und die Funktion `market` hat den Stand 5.8. Kosten entstehen keine, Konten bei Apple oder Google sind nicht nötig.

**iPhone und iPad, ab iOS 16.4:**

1. StockWatch in **Safari** öffnen.
2. Auf das **Teilen-Symbol** tippen, das Quadrat mit dem Pfeil nach oben. Je nach iOS-Version liegt es hinter den drei Punkten.
3. **„Zum Home-Bildschirm“** wählen. Ist „Als Web-App öffnen“ zu sehen, bleibt es eingeschaltet. Dann **„Hinzufügen“**.
4. Safari schließen und StockWatch über das **neue Symbol** öffnen. Einmal anmelden, denn die App hat einen eigenen Speicher.
5. **Mehr, Kursalarme** öffnen, unter „Push-Nachrichten“ auf **„Hier einschalten“** tippen und mit **„Erlauben“** bestätigen.
6. **„Testnachricht senden“** antippen.
7. Oben wählen, wie Kursalarme ankommen: E-Mail, Push oder beides.

**Android und PC:** „Hier einschalten“ genügt im Browser. Installieren geht über das Browsermenü.

| Es kommt nichts an | Prüfen |
|---|---|
| iPhone | Einstellungen, Mitteilungen, StockWatch: Mitteilungen erlaubt? Fokus aktiv? |
| „Hier einschalten“ fehlt auf dem iPhone | App über das Symbol öffnen, nicht über Safari |
| Hinweis auf den Kursdienst | Funktion `market` noch nicht aktualisiert |
| Gerät ist aus der Liste verschwunden | Das Gerät hat Push abgeschaltet, neu einschalten |

**Ohne Internet** zeigt StockWatch den letzten Stand mit Datum. Dafür muss die App auf diesem Gerät einmal mit Internet geöffnet worden sein. Auf fremden Geräten nach der Nutzung immer abmelden: Das löscht den gespeicherten Stand.

## 10. Tester einladen (ab 5.13)

Die Reihenfolge ist wichtig: erst die Prüfung einschalten, dann die Bestätigungsmail abschalten.

1. `supabase/migrations/20261228700000_einladung.sql` im SQL Editor ausführen.
2. Authentication, Hooks: „Before User Created“ hinzufügen, Typ Postgres, Schema `public`, Funktion `check_invite`.
3. Authentication, Sign In / Providers: „Allow new users to sign up“ bleibt an. Unter Email „Confirm email“ ausschalten, solange kein eigener Mailversand eingerichtet ist. Supabase schickt sonst Mails nur an das Projektteam, und Tester könnten ihr Konto nicht bestätigen.
4. Prüfen: In StockWatch ohne Code ein Konto anlegen. Es muss abgelehnt werden.

Ab 5.14 entstehen Einladungslinks im Adminbereich. Ohne ihn, im SQL Editor: `select public.new_invite(5, 30, 'Familie');` ergibt einen Code für 5 Konten, 30 Tage gültig. Alle Codes sperren: `delete from public.invite_codes where true;`

## 11. Impressum

Ab 5.14 im Adminbereich unter Einstellungen. Ersatzweise in GitHub unter Settings, Secrets and variables, Actions, Variables die Variable `VITE_IMPRESSUM` anlegen, je Zeile eine Angabe: Name, Straße, PLZ und Ort, E-Mail. Die Angaben stehen damit nicht im Quelltext, auf der Webseite aber öffentlich.

## 12. Adminbereich (ab 5.14)

1. `supabase/migrations/20261229100000_admin.sql` im SQL Editor ausführen und die Funktion `market` erneuern.
2. Den ersten Admin festlegen, mit der eigenen Adresse:

```sql
insert into public.user_access (user_id, role) select id, 'admin' from auth.users where email = 'DEINE-ADRESSE'
on conflict (user_id) do update set role = 'admin', status = 'active', until = null;
```

3. In StockWatch unter Einstellungen die Anmeldung in zwei Schritten einrichten. Ohne Code öffnet sich der Adminbereich nicht.

Weitere Admins ernennt man im Adminbereich unter Benutzer. Handy verloren: Abschnitt 7.
