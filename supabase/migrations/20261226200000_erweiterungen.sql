-- StockWatch 4.1: persönliche Einstellungen, Sparer-Pauschbetrag und Kursalarme.
-- Ergänzt nur neue Tabellen. Bestehende Aktien und Buchungen werden nicht verändert.
-- Kann gefahrlos mehrfach ausgeführt werden.

create table if not exists public.user_settings (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  prefs       jsonb not null default '{}' check (jsonb_typeof(prefs) = 'object' and length(prefs::text) <= 60000),
  alert_email text check (length(alert_email) <= 254 and alert_email ~ '^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$'),
  created_at  timestamptz not null default clock_timestamp(),
  updated_at  timestamptz not null default clock_timestamp()
);

create table if not exists public.tax_years (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  year       int not null check (year between 2009 and 2100),
  allowance  numeric not null default 1000 check (allowance >= 0 and allowance < 1e9),
  external   numeric not null default 0 check (external >= 0 and external < 1e12),
  bank_used  numeric check (bank_used >= 0 and bank_used < 1e9),
  note       text not null default '' check (length(note) <= 1000),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, year)
);

create table if not exists public.alerts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid(),
  security_id     uuid not null,
  -- buy/sell folgen Kauflimit und Verkaufsziel der Aktie, below/above haben eine eigene Grenze
  kind            text not null check (kind in ('buy', 'sell', 'below', 'above')),
  price           numeric check (price > 0 and price < 1e12),
  enabled         boolean not null default true,
  -- nach dem erneuten Aktivieren erst scharf, wenn der Kurs die Grenze wieder verlassen hat
  waiting         boolean not null default false,
  triggered_at    timestamptz,
  triggered_price numeric,
  quote_at        timestamptz,
  mail_state      text check (mail_state in ('pending', 'sent', 'failed', 'no_address')),
  mail_error      text check (length(mail_error) <= 300),
  mail_tries      int not null default 0,
  created_at      timestamptz not null default clock_timestamp(),
  updated_at      timestamptz not null default clock_timestamp(),
  foreign key (security_id, user_id) references public.securities (id, user_id) on delete cascade,
  check ((kind in ('below', 'above')) = (price is not null))
);
create unique index if not exists alerts_one_per_target on public.alerts (security_id, kind) where kind in ('buy', 'sell');
create index if not exists alerts_user on public.alerts (user_id);

-- Geheimer Schlüssel zwischen Zeitplan und Kursdienst, entsteht automatisch. Nur für den Server lesbar.
create table if not exists public.alert_config (
  only_row    boolean primary key default true check (only_row),
  key         text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  last_run    timestamptz,
  last_result text
);
insert into public.alert_config default values on conflict do nothing;

create or replace trigger touch before update on public.user_settings for each row execute function public.touch_row();
create or replace trigger touch before update on public.tax_years for each row execute function public.touch_row();
create or replace trigger touch before update on public.alerts for each row execute function public.touch_row();

-- Neues Kauflimit oder Verkaufsziel: der zugehörige Alarm ist wieder scharf.
create or replace function public.rearm_targets() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.buy_target is distinct from old.buy_target then
    update public.alerts set triggered_at = null, waiting = false, mail_state = null, mail_error = null, mail_tries = 0 where security_id = new.id and kind = 'buy';
  end if;
  if new.sell_target is distinct from old.sell_target then
    update public.alerts set triggered_at = null, waiting = false, mail_state = null, mail_error = null, mail_tries = 0 where security_id = new.id and kind = 'sell';
  end if;
  return null;
end $$;
create or replace trigger rearm_targets after update of buy_target, sell_target on public.securities
  for each row execute function public.rearm_targets();

-- Ändert nur die mitgeschickten Einstellungen, damit zwei Geräte sich nicht gegenseitig überschreiben.
create or replace function public.save_prefs(p_prefs jsonb) returns void language sql security invoker set search_path = '' as $$
  insert into public.user_settings (prefs) values (p_prefs)
  on conflict (user_id) do update set prefs = public.user_settings.prefs || excluded.prefs;
$$;
create or replace function public.save_alert_email(p_email text) returns void language sql security invoker set search_path = '' as $$
  insert into public.user_settings (alert_email) values (nullif(trim(p_email), ''))
  on conflict (user_id) do update set alert_email = excluded.alert_email;
$$;

-- Wiederherstellung aus einer Sicherung: Vorhandenes hat Vorrang.
create or replace function public.restore_extras(p_extras jsonb) returns void language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.user_settings (prefs, alert_email)
  values (coalesce(p_extras->'prefs', '{}'), p_extras->>'alert_email')
  on conflict (user_id) do update set prefs = excluded.prefs || public.user_settings.prefs, alert_email = coalesce(public.user_settings.alert_email, excluded.alert_email);
  insert into public.tax_years (year, allowance, external, bank_used, note)
  select x.year, x.allowance, x.external, x.bank_used, coalesce(x.note, '') from jsonb_populate_recordset(null::public.tax_years, coalesce(p_extras->'tax_years', '[]')) x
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
$$;

-- ---------- Nur für den Kursdienst ----------
-- Alarme, die geprüft oder deren E-Mail erneut versucht werden muss.
create or replace function public.open_alerts() returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select a.id, a.kind, a.waiting, a.triggered_at, a.triggered_price, a.quote_at, a.mail_state, s.symbol, s.name, s.currency, u.alert_email as email,
           case a.kind when 'buy' then s.buy_target when 'sell' then s.sell_target else a.price end as price_limit
    from public.alerts a join public.securities s on s.id = a.security_id left join public.user_settings u on u.user_id = a.user_id
    where a.enabled and (a.triggered_at is null or (a.mail_state in ('pending', 'failed') and a.mail_tries < 5))
  ) x where x.price_limit is not null or x.triggered_at is not null;
$$;
-- Löst höchstens einmal aus: true bekommt nur der erste Aufruf.
create or replace function public.trigger_alert(p_id uuid, p_price numeric, p_quote_at timestamptz) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.alerts set triggered_at = clock_timestamp(), triggered_price = p_price, quote_at = p_quote_at, mail_state = 'pending', mail_error = null, mail_tries = 0
  where id = p_id and enabled and not waiting and triggered_at is null;
  return found;
end $$;
create or replace function public.arm_alert(p_id uuid) returns void language sql security invoker set search_path = '' as $$
  update public.alerts set waiting = false where id = p_id and waiting;
$$;
create or replace function public.alert_mail_result(p_id uuid, p_state text, p_error text) returns void language sql security invoker set search_path = '' as $$
  update public.alerts set mail_state = p_state, mail_error = nullif(left(p_error, 300), ''), mail_tries = mail_tries + 1 where id = p_id;
$$;
create or replace function public.alert_run_done(p_result text) returns void language sql security invoker set search_path = '' as $$
  update public.alert_config set last_run = clock_timestamp(), last_result = left(p_result, 300) where only_row; -- Supabase lehnt UPDATE ohne WHERE ab
$$;
-- Zeigt der Oberfläche, ob die Überwachung läuft. Der Schlüssel bleibt geheim.
create or replace function public.alert_status() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('last_run', last_run, 'last_result', last_result) from public.alert_config;
$$;

alter table public.user_settings enable row level security;
alter table public.tax_years enable row level security;
alter table public.alerts enable row level security;
alter table public.alert_config enable row level security;
drop policy if exists own_rows on public.user_settings;
drop policy if exists own_rows on public.tax_years;
drop policy if exists own_rows on public.alerts;
create policy own_rows on public.user_settings for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.tax_years for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.alerts for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.user_settings, public.tax_years, public.alerts, public.alert_config from anon, authenticated;
grant select, insert, update, delete on public.user_settings, public.tax_years, public.alerts to authenticated;
grant select on public.securities, public.user_settings to service_role;
grant select, update on public.alerts, public.alert_config to service_role;

revoke execute on function public.rearm_targets(), public.save_prefs(jsonb), public.save_alert_email(text), public.restore_extras(jsonb), public.delete_all_data(),
  public.open_alerts(), public.trigger_alert(uuid, numeric, timestamptz), public.arm_alert(uuid), public.alert_mail_result(uuid, text, text),
  public.alert_run_done(text), public.alert_status() from public, anon, authenticated;
grant execute on function public.save_prefs(jsonb), public.save_alert_email(text), public.restore_extras(jsonb), public.delete_all_data(), public.alert_status() to authenticated;
grant execute on function public.open_alerts(), public.trigger_alert(uuid, numeric, timestamptz), public.arm_alert(uuid), public.alert_mail_result(uuid, text, text),
  public.alert_run_done(text) to service_role;
