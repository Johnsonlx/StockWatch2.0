-- StockWatch 5.8: Push-Nachrichten für Kursalarme und Fehlerprotokoll des Browsers.
-- Legt nur Neues an. Aktien, Buchungen und Alarme bleiben unverändert. Kann gefahrlos mehrfach ausgeführt werden.

-- ---------- Push ----------
-- Schlüsselpaar des eigenen Kursdienstes. Er legt es beim ersten Einschalten selbst an; niemand sonst kann es lesen.
create table if not exists public.push_config (
  only_row    boolean primary key default true check (only_row),
  public_key  text not null,
  private_key text not null
);
-- Geräte, auf denen Push eingeschaltet ist
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint   text not null unique check (length(endpoint) between 20 and 1000),
  p256dh     text not null check (length(p256dh) between 40 and 200),
  auth       text not null check (length(auth) between 10 and 100),
  label      text not null default '' check (length(label) <= 60),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);
-- Weg der Benachrichtigung: E-Mail wie bisher, nur Push oder beides
alter table public.user_settings add column if not exists alert_channel text not null default 'mail' check (alert_channel in ('mail', 'push', 'both'));
alter table public.alerts add column if not exists push_state text check (push_state in ('sent', 'failed'));
alter table public.alerts drop constraint if exists alerts_mail_state_check;
alter table public.alerts add constraint alerts_mail_state_check check (mail_state in ('pending', 'sent', 'failed', 'no_address', 'skipped'));
alter table public.alert_events drop constraint if exists alert_events_event_check;
alter table public.alert_events add constraint alert_events_event_check check (event in ('triggered', 'mail_sent', 'mail_failed', 'no_address', 'check_failed', 'push_sent', 'push_failed'));

-- Ein Gerät gehört immer dem Konto, das dort zuletzt Push eingeschaltet hat.
create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text, p_label text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  if (select count(*) from public.push_subscriptions where user_id = auth.uid()) >= 10 then raise exception 'Höchstens zehn Geräte.' using errcode = '23514'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, label) values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_label, ''), 60));
end $$;
create or replace function public.save_alert_channel(p_channel text) returns void language sql security invoker set search_path = '' as $$
  insert into public.user_settings (alert_channel) values (p_channel) on conflict (user_id) do update set alert_channel = excluded.alert_channel;
$$;

create or replace function public.open_alerts() returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select a.id, a.kind, a.waiting, a.triggered_at, a.triggered_price, a.quote_at, a.mail_state, a.push_state, s.symbol, s.name, s.currency, u.alert_email as email, coalesce(u.alert_channel, 'mail') as channel,
           coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)) from public.push_subscriptions p where p.user_id = a.user_id), '[]') as devices,
           case a.kind when 'buy' then s.buy_target when 'sell' then s.sell_target else a.price end as price_limit
    from public.alerts a join public.securities s on s.id = a.security_id left join public.user_settings u on u.user_id = a.user_id
    where a.enabled and (a.triggered_at is null or (a.mail_state in ('pending', 'failed') and a.mail_tries < 5))
  ) x where x.price_limit is not null or x.triggered_at is not null;
$$;
create or replace function public.trigger_alert(p_id uuid, p_price numeric, p_quote_at timestamptz) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.alerts set triggered_at = clock_timestamp(), triggered_price = p_price, quote_at = p_quote_at, mail_state = 'pending', mail_error = null, mail_tries = 0, push_state = null
  where id = p_id and enabled and not waiting and triggered_at is null;
  if not found then return false; end if;
  perform public.log_alert(p_id, 'triggered', trim_scale(p_price)::text);
  return true;
end $$;
create or replace function public.alert_mail_result(p_id uuid, p_state text, p_error text) returns void language plpgsql security invoker set search_path = '' as $$
declare n int;
begin
  update public.alerts set mail_state = p_state, mail_error = nullif(left(p_error, 300), ''), mail_tries = mail_tries + 1 where id = p_id returning mail_tries into n;
  if p_state = 'skipped' then return; end if; -- nur Push gewünscht und angekommen
  perform public.log_alert(p_id, case p_state when 'sent' then 'mail_sent' when 'no_address' then 'no_address' else 'mail_failed' end,
    case when p_state = 'failed' then format('Versuch %s von 5: %s', n, p_error) else '' end);
end $$;
create or replace function public.alert_push_result(p_id uuid, p_state text, p_detail text) returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.alerts set push_state = p_state where id = p_id;
  perform public.log_alert(p_id, case p_state when 'sent' then 'push_sent' else 'push_failed' end, p_detail);
end $$;

-- ---------- Fehlerprotokoll ----------
-- Technische Fehler im Browser, ohne Beträge und ohne Aktiennamen. Die App entfernt sie vor dem Senden, die Datenbank alle Zahlen noch einmal.
create table if not exists public.client_errors (
  id      bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  at      timestamptz not null default clock_timestamp(),
  version text not null default '' check (length(version) <= 20),
  page    text not null default '' check (page ~ '^[a-z/]{0,40}$'),
  message text not null,
  place   text not null default '' check (length(place) <= 400),
  browser text not null default '' check (length(browser) <= 60)
);
create index if not exists client_errors_user on public.client_errors (user_id, at desc);
create or replace function public.guard_error() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.at := clock_timestamp();
  new.message := left(regexp_replace(new.message, '[0-9]+', '#', 'g'), 200);
  delete from public.client_errors where user_id = new.user_id and at < now() - interval '30 days';
  -- Eine Fehlerschleife darf die Datenbank nicht füllen.
  if (select count(*) from public.client_errors where user_id = new.user_id and at > now() - interval '24 hours') >= 50 then return null; end if;
  return new;
end $$;
create or replace trigger guard before insert on public.client_errors for each row execute function public.guard_error();
create or replace function public.clean_errors() returns void language sql security invoker set search_path = '' as $$
  delete from public.client_errors where at < now() - interval '30 days';
$$;
do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('stockwatch-fehler', '40 3 * * *', 'select public.clean_errors()');
  end if;
end $$;

create or replace function public.delete_all_data() returns void language sql security invoker set search_path = '' as $$
  delete from public.securities where user_id = auth.uid();
  delete from public.tax_years where user_id = auth.uid();
  delete from public.user_settings where user_id = auth.uid();
  delete from public.transaction_log where user_id = auth.uid();
  delete from public.alert_events where user_id = auth.uid();
  delete from public.backups where user_id = auth.uid();
  delete from public.push_subscriptions where user_id = auth.uid();
  delete from public.client_errors where user_id = auth.uid();
  select public.drop_my_depots();
$$;

-- ---------- Zugriffsrechte ----------
alter table public.push_config enable row level security; -- ohne Regel: für die App unsichtbar
revoke all on public.push_config from anon, authenticated;
grant select, insert on public.push_config to service_role;
do $$
declare t text;
begin
  foreach t in array array['push_subscriptions', 'client_errors'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('create policy own_rows on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('drop policy if exists mfa_gate on public.%I', t);
    execute format('create policy mfa_gate on public.%I as restrictive for all to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select, delete on public.push_subscriptions to authenticated;
grant select, insert, delete on public.client_errors to authenticated;
grant select, delete on public.push_subscriptions to service_role;
revoke execute on function public.save_push(text, text, text, text), public.save_alert_channel(text), public.alert_push_result(uuid, text, text), public.guard_error(), public.clean_errors() from public, anon, authenticated;
grant execute on function public.save_push(text, text, text, text), public.save_alert_channel(text) to authenticated;
grant execute on function public.alert_push_result(uuid, text, text) to service_role;
