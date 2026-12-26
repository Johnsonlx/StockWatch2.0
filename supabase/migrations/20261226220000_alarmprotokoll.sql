-- StockWatch 4.3: Protokoll der Kursalarme, Freistellungsaufträge und Quellensteuer.
-- Ergänzt nur Neues, verändert keine Aktien, Buchungen oder Alarme. Kann gefahrlos mehrfach ausgeführt werden.

alter table public.tax_years add column if not exists orders numeric check (orders >= 0 and orders < 1e9);
alter table public.tax_years add column if not exists foreign_tax numeric check (foreign_tax >= 0 and foreign_tax < 1e9);

-- Was mit einem Alarm geschah. Name und Symbol stehen dabei, damit der Eintrag auch nach dem Löschen lesbar bleibt.
create table if not exists public.alert_events (
  id       bigint generated always as identity primary key,
  user_id  uuid not null references auth.users (id) on delete cascade,
  alert_id uuid not null,
  symbol   text not null,
  name     text not null,
  event    text not null check (event in ('triggered', 'mail_sent', 'mail_failed', 'no_address', 'check_failed')),
  detail   text not null default '',
  at       timestamptz not null default clock_timestamp()
);
create index if not exists alert_events_user on public.alert_events (user_id, id desc);
create index if not exists alert_events_alert on public.alert_events (alert_id, id desc);
-- Jeder Lauf der automatischen Prüfung
create table if not exists public.alert_runs (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default clock_timestamp(),
  result text not null
);

create or replace function public.log_alert(p_id uuid, p_event text, p_detail text) returns void language sql security invoker set search_path = '' as $$
  insert into public.alert_events (user_id, alert_id, symbol, name, event, detail)
  select a.user_id, a.id, s.symbol, s.name, p_event, left(coalesce(p_detail, ''), 300)
  from public.alerts a join public.securities s on s.id = a.security_id where a.id = p_id;
$$;
create or replace function public.trigger_alert(p_id uuid, p_price numeric, p_quote_at timestamptz) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.alerts set triggered_at = clock_timestamp(), triggered_price = p_price, quote_at = p_quote_at, mail_state = 'pending', mail_error = null, mail_tries = 0
  where id = p_id and enabled and not waiting and triggered_at is null;
  if not found then return false; end if;
  perform public.log_alert(p_id, 'triggered', trim_scale(p_price)::text);
  return true;
end $$;
create or replace function public.alert_mail_result(p_id uuid, p_state text, p_error text) returns void language plpgsql security invoker set search_path = '' as $$
declare n int;
begin
  update public.alerts set mail_state = p_state, mail_error = nullif(left(p_error, 300), ''), mail_tries = mail_tries + 1 where id = p_id returning mail_tries into n;
  perform public.log_alert(p_id, case p_state when 'sent' then 'mail_sent' when 'no_address' then 'no_address' else 'mail_failed' end,
    case when p_state = 'failed' then format('Versuch %s von 5: %s', n, p_error) else '' end);
end $$;
-- Prüfung nicht möglich, etwa ohne aktuellen Kurs. Derselbe Grund wird je Alarm höchstens einmal am Tag vermerkt.
create or replace function public.alert_check_failed(p_id uuid, p_reason text) returns void language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.alert_events e where e.alert_id = p_id and e.event = 'check_failed' and e.detail = left(p_reason, 300) and e.at > now() - interval '24 hours') then return; end if;
  perform public.log_alert(p_id, 'check_failed', p_reason);
end $$;
create or replace function public.alert_run_done(p_result text) returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.alert_config set last_run = clock_timestamp(), last_result = left(p_result, 300) where only_row;
  insert into public.alert_runs (result) values (left(p_result, 300));
  delete from public.alert_runs where at < now() - interval '14 days';
  delete from public.alert_events where at < now() - interval '365 days';
end $$;
create or replace function public.recent_alert_runs() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', r.at, 'result', r.result) order by r.id desc), '[]') from (select * from public.alert_runs order by id desc limit 10) r;
$$;

create or replace function public.restore_extras(p_extras jsonb) returns void language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.user_settings (prefs, alert_email)
  values (coalesce(p_extras->'prefs', '{}'), p_extras->>'alert_email')
  on conflict (user_id) do update set prefs = excluded.prefs || public.user_settings.prefs, alert_email = coalesce(public.user_settings.alert_email, excluded.alert_email);
  insert into public.tax_years (year, allowance, external, bank_used, orders, foreign_tax, note)
  select x.year, x.allowance, x.external, x.bank_used, x.orders, x.foreign_tax, coalesce(x.note, '') from jsonb_populate_recordset(null::public.tax_years, coalesce(p_extras->'tax_years', '[]')) x
  on conflict (user_id, year) do nothing;
  insert into public.alerts (security_id, kind, price, enabled, waiting)
  select s.id, r.v->>'kind', (r.v->>'price')::numeric, (r.v->>'enabled')::boolean, true
  from jsonb_array_elements(coalesce(p_extras->'alerts', '[]')) r(v)
  join public.securities s on s.user_id = auth.uid() and s.symbol = r.v->>'symbol'
  where not exists (select 1 from public.alerts a where a.security_id = s.id and a.kind = r.v->>'kind' and a.price is not distinct from (r.v->>'price')::numeric);
end $$;
create or replace function public.delete_all_data() returns void language sql security invoker set search_path = '' as $$
  delete from public.securities where user_id = auth.uid();
  delete from public.tax_years where user_id = auth.uid();
  delete from public.user_settings where user_id = auth.uid();
  delete from public.transaction_log where user_id = auth.uid();
  delete from public.alert_events where user_id = auth.uid();
$$;

alter table public.alert_events enable row level security;
alter table public.alert_runs enable row level security;
drop policy if exists own_rows on public.alert_events;
create policy own_rows on public.alert_events for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.alert_events, public.alert_runs from anon, authenticated;
grant select, delete on public.alert_events to authenticated;
grant select, insert, delete on public.alert_events, public.alert_runs to service_role;
revoke execute on function public.log_alert(uuid, text, text), public.trigger_alert(uuid, numeric, timestamptz), public.alert_mail_result(uuid, text, text), public.alert_check_failed(uuid, text),
  public.alert_run_done(text), public.recent_alert_runs(), public.restore_extras(jsonb), public.delete_all_data() from public, anon, authenticated;
grant execute on function public.log_alert(uuid, text, text), public.trigger_alert(uuid, numeric, timestamptz), public.alert_mail_result(uuid, text, text), public.alert_check_failed(uuid, text), public.alert_run_done(text) to service_role;
grant execute on function public.recent_alert_runs(), public.restore_extras(jsonb), public.delete_all_data() to authenticated;
