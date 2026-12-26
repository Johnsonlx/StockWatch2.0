-- Prüft die Kursalarme automatisch, auch wenn StockWatch nirgends geöffnet ist:
-- montags bis freitags von 6 bis 21:59 Uhr UTC, alle 15 Minuten.
-- Vorher müssen die Migration "erweiterungen" und die neue Funktion "market" eingespielt sein.
-- DEIN-PROJEKT durch die eigene Projektkennung ersetzen.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('stockwatch-alarme', '*/15 6-21 * * 1-5', $$
  select net.http_post(
    url := 'https://DEIN-PROJEKT.supabase.co/functions/v1/market',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-alarm-key', (select key from public.alert_config)),
    body := '{"action":"check-alerts"}'::jsonb,
    timeout_milliseconds := 60000)
$$);

-- Ausschalten:  select cron.unschedule('stockwatch-alarme');
