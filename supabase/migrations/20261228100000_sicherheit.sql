-- StockWatch 5.4: Anmeldung in zwei Schritten, wöchentliche Sicherung, Zustand der Kursquellen.
-- Ergänzt nur Neues, verändert keine Aktien und keine Buchungen. Kann gefahrlos mehrfach ausgeführt werden.

-- ---------- Anmeldung in zwei Schritten ----------
-- Wahr, wenn der Nutzer keinen Code eingerichtet hat oder sich in dieser Sitzung schon mit Code angemeldet hat.
create or replace function public.mfa_ok() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal', '') = 'aal2'
    or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;
revoke execute on function public.mfa_ok() from public, anon, authenticated;
grant execute on function public.mfa_ok() to authenticated;

-- ---------- Wöchentliche Sicherung ----------
create table if not exists public.backups (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz not null default clock_timestamp(),
  securities   int not null,
  transactions int not null,
  bytes        int not null,
  payload      jsonb not null
);
create index if not exists backups_user on public.backups (user_id, created_at desc);

-- Derselbe Inhalt wie „Sicherung herunterladen“ (src/core/transfer.ts, makeBackup). Reihenfolge wie in src/core/ledger.ts.
create or replace function public.build_backup(p_user uuid) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'format', 'stockwatch-backup', 'version', 4,
    'exported', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'securities', coalesce((select jsonb_agg(jsonb_build_object('symbol', s.symbol, 'name', s.name, 'currency', s.currency, 'exchange', s.exchange,
        'watched', s.watched, 'sell_target', s.sell_target::text, 'buy_target', s.buy_target::text, 'note', s.note) order by s.id)
      from public.securities s where s.user_id = p_user), '[]'),
    'transactions', coalesce((select jsonb_agg(jsonb_build_object('symbol', s.symbol, 'import_ref', coalesce(t.import_ref, 'tx:' || t.id::text), 'kind', t.kind,
        'trade_date', t.trade_date::text, 'trade_time', t.trade_time::text, 'quantity', t.quantity::text, 'price', t.price::text, 'amount', t.amount::text, 'ratio', t.ratio::text,
        'currency', t.currency, 'fx_rate', t.fx_rate::text, 'fee', t.fee::text, 'tax', t.tax::text, 'note', t.note)
        order by t.trade_date, case t.kind when 'split' then 0 when 'buy' then 1 when 'sell' then 2 else 3 end, t.trade_time nulls first, t.created_at, t.id)
      from public.transactions t join public.securities s on s.id = t.security_id where t.user_id = p_user), '[]'),
    'extras', jsonb_build_object(
      'prefs', coalesce((select u.prefs from public.user_settings u where u.user_id = p_user), '{}'),
      'alert_email', (select u.alert_email from public.user_settings u where u.user_id = p_user),
      'tax_years', coalesce((select jsonb_agg(jsonb_build_object('year', y.year, 'allowance', trim_scale(y.allowance)::text, 'external', trim_scale(y.external)::text,
          'bank_used', trim_scale(y.bank_used)::text, 'orders', trim_scale(y.orders)::text, 'foreign_tax', trim_scale(y.foreign_tax)::text, 'note', y.note) order by y.year)
        from public.tax_years y where y.user_id = p_user), '[]'),
      'alerts', coalesce((select jsonb_agg(jsonb_build_object('symbol', s.symbol, 'kind', a.kind, 'price', a.price::text, 'enabled', a.enabled) order by a.created_at)
        from public.alerts a join public.securities s on s.id = a.security_id where a.user_id = p_user), '[]')));
$$;

-- Sichert jedes Depot, dessen letzte Sicherung älter als sechs Tage ist, und behält je Nutzer die letzten acht.
-- Ein leeres Depot wird übersprungen, damit es keine gefüllte Sicherung verdrängt.
create or replace function public.weekly_backup() returns int language plpgsql security invoker set search_path = '' as $$
declare u uuid; p jsonb; n int := 0;
begin
  for u in select distinct s.user_id from public.securities s
           where not exists (select 1 from public.backups b where b.user_id = s.user_id and b.created_at > now() - interval '6 days') loop
    p := public.build_backup(u);
    insert into public.backups (user_id, securities, transactions, bytes, payload)
    values (u, jsonb_array_length(p->'securities'), jsonb_array_length(p->'transactions'), octet_length(p::text), p);
    delete from public.backups b where b.user_id = u and b.id not in (select x.id from public.backups x where x.user_id = u order by x.created_at desc, x.id desc limit 8);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- Zustand der Kursquellen ----------
create table if not exists public.source_status (
  source        text primary key check (length(source) <= 40),
  last_ok       timestamptz,
  last_error_at timestamptz,
  last_error    text check (length(last_error) <= 200)
);
create or replace function public.source_result(p_source text, p_error text) returns void language sql security invoker set search_path = '' as $$
  insert into public.source_status as s (source, last_ok, last_error_at, last_error)
  values (p_source, case when p_error is null then clock_timestamp() end, case when p_error is not null then clock_timestamp() end, left(p_error, 200))
  on conflict (source) do update set last_ok = coalesce(excluded.last_ok, s.last_ok), last_error_at = coalesce(excluded.last_error_at, s.last_error_at), last_error = coalesce(excluded.last_error, s.last_error);
$$;

-- ---------- Bestehende Funktionen ----------
-- Fehlt der Code, meldet das die Datenbank deutlich. Sonst sähe ein Gerät mit alter Anmeldung ein scheinbar leeres Depot.
create or replace function public.depot_version() returns text language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.mfa_ok() then raise exception 'MFA_REQUIRED' using errcode = 'P0001'; end if;
  return concat_ws('|', (select count(*) || '/' || coalesce(sum(extract(epoch from updated_at)), 0) from public.securities where user_id = auth.uid()),
                        (select count(*) || '/' || coalesce(sum(extract(epoch from updated_at)), 0) from public.transactions where user_id = auth.uid()));
end $$;
create or replace function public.alert_status() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('last_run', last_run, 'last_result', last_result) from public.alert_config where public.mfa_ok();
$$;
create or replace function public.recent_alert_runs() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', r.at, 'result', r.result) order by r.id desc), '[]') from (select * from public.alert_runs where public.mfa_ok() order by id desc limit 10) r;
$$;
create or replace function public.delete_all_data() returns void language sql security invoker set search_path = '' as $$
  delete from public.securities where user_id = auth.uid();
  delete from public.tax_years where user_id = auth.uid();
  delete from public.user_settings where user_id = auth.uid();
  delete from public.transaction_log where user_id = auth.uid();
  delete from public.alert_events where user_id = auth.uid();
  delete from public.backups where user_id = auth.uid();
$$;

-- ---------- Zugriffsrechte ----------
alter table public.backups enable row level security;
alter table public.source_status enable row level security;
drop policy if exists own_rows on public.backups;
create policy own_rows on public.backups for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists readable on public.source_status;
create policy readable on public.source_status for select to authenticated using (true);
revoke all on public.backups, public.source_status from anon, authenticated;
-- Sicherungen entstehen nur durch die Datenbank selbst und lassen sich nicht verändern.
grant select, delete on public.backups to authenticated;
grant select on public.source_status to authenticated;
grant select, insert, update on public.source_status to service_role;
revoke execute on function public.build_backup(uuid), public.weekly_backup(), public.source_result(text, text), public.depot_version(), public.alert_status(), public.recent_alert_runs(), public.delete_all_data() from public, anon, authenticated;
grant execute on function public.source_result(text, text) to service_role;
grant execute on function public.depot_version(), public.alert_status(), public.recent_alert_runs(), public.delete_all_data() to authenticated;

-- „restrictive“ gilt zusätzlich zu den bestehenden Regeln: ohne Code keine Zeile, weder lesen noch schreiben.
-- Die Tabellen der ersten Version (sw_…) sind dabei, weil dort noch alte Depotdaten liegen können. Ihr Inhalt bleibt unberührt.
do $$
declare t text;
begin
  foreach t in array array['securities', 'transactions', 'user_settings', 'tax_years', 'alerts', 'transaction_log', 'alert_events', 'backups', 'source_status', 'sw_portfolio', 'sw_userdata'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists mfa_gate on public.%I', t);
      execute format('create policy mfa_gate on public.%I as restrictive for all to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()))', t);
    end if;
  end loop;
end $$;

-- Selbstprüfung: Scheitert der Zugriff auf die Anmeldedaten, bricht alles ab und nichts wird geändert.
select public.mfa_ok();
-- Die erste Sicherung entsteht sofort, danach jeden Sonntag um 3:15 Uhr UTC.
select public.weekly_backup();
do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('stockwatch-sicherung', '15 3 * * 0', 'select public.weekly_backup()');
  else
    raise notice 'pg_cron fehlt: Die wöchentliche Sicherung läuft nicht von selbst.';
  end if;
end $$;
