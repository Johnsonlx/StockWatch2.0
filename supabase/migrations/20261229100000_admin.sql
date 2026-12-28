-- StockWatch 5.14: Adminbereich mit Rechten je Nutzer, Einladungen, Einstellungen und Protokoll.
-- Legt nur Neues an. Aktien, Buchungen und Konten bleiben unverändert. Kann gefahrlos mehrfach ausgeführt werden.

-- ---------- Rechte je Konto ----------
-- Ohne Zeile gilt: normaler Nutzer, aktiv, alles erlaubt. Bestehende Konten ändern sich dadurch nicht.
create table if not exists public.user_access (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'user' check (role in ('user', 'admin')),
  status     text not null default 'active' check (status in ('active', 'readonly', 'blocked')),
  alerts     boolean not null default true,  -- darf Kursalarme anlegen, sie werden geprüft
  mail       boolean not null default true,  -- darf Alarme per E-Mail bekommen
  until      date,                           -- letzter Tag des Zugangs, danach gesperrt
  note       text not null default '' check (length(note) <= 200),
  updated_at timestamptz not null default clock_timestamp(),
  check (role <> 'admin' or (status = 'active' and until is null))
);
create table if not exists public.app_settings (
  only_row    boolean primary key default true check (only_row),
  signup_open boolean not null default true,
  notice      text not null default '' check (length(notice) <= 400),
  imprint     text not null default '' check (length(imprint) <= 500)
);
insert into public.app_settings default values on conflict do nothing;
-- Wer hat im Adminbereich was getan. Wird nach einem Jahr gelöscht.
create table if not exists public.admin_log (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default clock_timestamp(),
  admin  text not null,
  action text not null,
  target text not null default '',
  detail text not null default ''
);
-- Neue Codes bleiben für den Admin lesbar, damit er den Link jederzeit kopieren kann.
alter table public.invite_codes add column if not exists code text;

create or replace function public.my_status() returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select case when a.until < (now() at time zone 'Europe/Berlin')::date then 'blocked' else a.status end from public.user_access a where a.user_id = auth.uid()), 'active');
$$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_access a where a.user_id = auth.uid() and a.role = 'admin' and a.status = 'active');
$$;
-- Zeitpunkt des letzten Codes aus der Authenticator-App, vom Anmeldedienst im Token bestätigt
create or replace function public.code_at() returns timestamptz language sql stable set search_path = '' as $$
  select to_timestamp(max((e->>'timestamp')::bigint)) from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]' end) e
  where jsonb_typeof(e) = 'object' and e->>'method' = 'totp' and auth.jwt()->>'aal' = 'aal2';
$$;
-- Der Adminbereich ist eine Stunde nach der Eingabe des Codes offen.
create or replace function public.admin_ok() returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() and coalesce(public.code_at() > now() - interval '60 minutes', false);
$$;
create or replace function public.admin_guard() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'KEIN_ADMIN' using errcode = 'P0001'; end if;
  if not public.admin_ok() then raise exception 'ADMIN_CODE' using errcode = 'P0001'; end if;
end $$;
create or replace function public.admin_write_log(p_action text, p_target text, p_detail text) returns void language sql security definer set search_path = '' as $$
  insert into public.admin_log (admin, action, target, detail) values (coalesce((select email from auth.users where id = auth.uid()), 'SQL-Editor'), p_action, coalesce(p_target, ''), left(coalesce(p_detail, ''), 400));
  delete from public.admin_log where at < now() - interval '365 days';
$$;

-- ---------- Durchsetzung ----------
-- Gesperrt: keine Zeile, weder lesen noch schreiben.
do $$
declare t text;
begin
  foreach t in array array['securities', 'transactions', 'user_settings', 'tax_years', 'alerts', 'transaction_log', 'alert_events', 'backups', 'depots', 'cash_entries', 'savings_plans', 'plan_runs', 'push_subscriptions', 'client_errors', 'sw_portfolio', 'sw_userdata'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists access_gate on public.%I', t);
      execute format('create policy access_gate on public.%I as restrictive for all to authenticated using ((select public.my_status()) <> ''blocked'') with check ((select public.my_status()) <> ''blocked'')', t);
    end if;
  end loop;
end $$;
-- Nur lesen: Jede Änderung wird mit klarer Meldung abgelehnt. Der Kursdienst und die Datenbank selbst haben keine auth.uid() und sind nicht betroffen.
create or replace function public.guard_write() returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and public.my_status() <> 'active' then raise exception 'NUR_LESEN' using errcode = 'P0001'; end if;
  return null;
end $$;
do $$
declare t text;
begin
  foreach t in array array['securities', 'transactions', 'user_settings', 'tax_years', 'alerts', 'backups', 'depots', 'cash_entries', 'savings_plans', 'plan_runs'] loop
    execute format('create or replace trigger guard_write before insert or update or delete on public.%I for each statement execute function public.guard_write()', t);
  end loop;
end $$;
create or replace function public.guard_alert_right() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.user_access a where a.user_id = auth.uid() and not a.alerts) then raise exception 'KEIN_ALARM' using errcode = 'P0001'; end if;
  return null;
end $$;
create or replace trigger guard_alert_right before insert on public.alerts for each statement execute function public.guard_alert_right();

create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text, p_label text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.mfa_ok() or public.my_status() = 'blocked' then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  if (select count(*) from public.push_subscriptions where user_id = auth.uid()) >= 10 then raise exception 'Höchstens zehn Geräte.' using errcode = '23514'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, label) values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_label, ''), 60));
end $$;
create or replace function public.drop_my_depots() returns void language sql security definer set search_path = '' as $$
  delete from public.depots where user_id = auth.uid() and public.mfa_ok() and public.my_status() = 'active';
$$;
-- Alarme gesperrter oder dafür nicht freigegebener Konten werden nicht geprüft; ohne E-Mail-Recht geht keine Mail raus.
create or replace function public.open_alerts() returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select a.id, a.kind, a.waiting, a.triggered_at, a.triggered_price, a.quote_at, a.mail_state, a.push_state, s.symbol, s.name, s.currency, case when coalesce(r.mail, true) then u.alert_email end as email, coalesce(u.alert_channel, 'mail') as channel,
           coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)) from public.push_subscriptions p where p.user_id = a.user_id), '[]') as devices,
           case a.kind when 'buy' then s.buy_target when 'sell' then s.sell_target else a.price end as price_limit
    from public.alerts a join public.securities s on s.id = a.security_id left join public.user_settings u on u.user_id = a.user_id left join public.user_access r on r.user_id = a.user_id
    where a.enabled and (a.triggered_at is null or (a.mail_state in ('pending', 'failed') and a.mail_tries < 5))
      and coalesce(r.alerts and r.status <> 'blocked' and (r.until is null or r.until >= (now() at time zone 'Europe/Berlin')::date), true)
  ) x where x.price_limit is not null or x.triggered_at is not null;
$$;
create or replace function public.use_market(p_user uuid, p_units int) returns boolean language plpgsql security invoker set search_path = '' as $$
declare c int; n int;
begin
  if exists (select 1 from public.user_access a where a.user_id = p_user and (a.status = 'blocked' or a.until < (now() at time zone 'Europe/Berlin')::date)) then return false; end if;
  insert into public.market_usage as m (user_id, slot, calls, units) values (p_user, date_trunc('minute', clock_timestamp()), 1, least(greatest(p_units, 1), 1000))
  on conflict (user_id, slot) do update set calls = m.calls + 1, units = m.units + excluded.units returning m.calls, m.units into c, n;
  if c = 1 then delete from public.market_usage m where m.user_id = p_user and m.slot < now() - interval '24 hours'; end if;
  return c <= 300 and n <= 10000 and (select sum(m.calls) from public.market_usage m where m.user_id = p_user and m.slot > now() - interval '24 hours') <= 20000;
end $$;
-- Der Kursdienst fragt vor einer Testmail, ob das Konto E-Mails bekommen darf.
create or replace function public.mail_allowed(p_user uuid) returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce((select a.mail and a.alerts from public.user_access a where a.user_id = p_user), true);
$$;
create or replace function public.check_invite(event jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not (select signup_open from public.app_settings) then return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Die Registrierung ist zurzeit geschlossen.')); end if;
  update public.invite_codes set used = used + 1
  where hash = public.invite_hash(event->'user'->'user_metadata'->>'invite') and used < max_uses and expires_at > now();
  if found then return '{}'::jsonb; end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Der Einladungscode fehlt, stimmt nicht oder ist abgelaufen.'));
end $$;
create or replace function public.new_invite(p_uses int default 10, p_days int default 60, p_note text default '') returns text language plpgsql security invoker set search_path = '' as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
begin
  c := substr(c, 1, 4) || '-' || substr(c, 5, 4) || '-' || substr(c, 9, 4);
  insert into public.invite_codes (hash, code, note, max_uses, expires_at) values (public.invite_hash(c), c, p_note, p_uses, now() + make_interval(days => p_days));
  return c;
end $$;

-- ---------- Für jede Anmeldung ----------
-- Eigene Rechte und die Mitteilung des Betreibers
create or replace function public.my_access() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', public.my_status(), 'admin', public.is_admin(), 'open_until', case when public.admin_ok() then public.code_at() + interval '60 minutes' end,
    'alerts', coalesce((select a.alerts from public.user_access a where a.user_id = auth.uid()), true), 'mail', coalesce((select a.mail from public.user_access a where a.user_id = auth.uid()), true),
    'until', (select a.until from public.user_access a where a.user_id = auth.uid()), 'notice', (select s.notice from public.app_settings s));
$$;
-- Öffentlich, auch ohne Anmeldung: Impressum und ob neue Konten möglich sind
create or replace function public.public_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('imprint', s.imprint, 'signup_open', s.signup_open) from public.app_settings s;
$$;

-- ---------- Nur für Admins ----------
create or replace function public.admin_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'users', (select count(*) from auth.users), 'new_users', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'active_today', (select count(distinct m.user_id) from public.market_usage m where m.slot > now() - interval '24 hours'),
    'blocked', (select count(*) from public.user_access a where a.status = 'blocked' or a.until < (now() at time zone 'Europe/Berlin')::date),
    'invites', (select count(*) from public.invite_codes i where i.used < i.max_uses and i.expires_at > now()),
    'transactions', (select count(*) from public.transactions), 'db_bytes', pg_database_size(current_database()),
    'calls', (select coalesce(sum(m.calls), 0) from public.market_usage m where m.slot > now() - interval '24 hours'),
    'errors', (select count(*) from public.client_errors e where e.at > now() - interval '7 days'),
    'last_run', (select c.last_run from public.alert_config c), 'signup_open', (select s.signup_open from public.app_settings s));
end $$;
-- Nur Verwaltungsdaten: keine Aktien, keine Beträge.
create or replace function public.admin_users() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at, 'me', u.id = auth.uid(),
      'role', coalesce(a.role, 'user'), 'status', coalesce(a.status, 'active'), 'alerts', coalesce(a.alerts, true), 'mail', coalesce(a.mail, true), 'until', a.until, 'note', coalesce(a.note, ''),
      'two_step', exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
      'invite', (select i.note from public.invite_codes i where i.hash = public.invite_hash(u.raw_user_meta_data->>'invite')),
      'transactions', (select count(*) from public.transactions t where t.user_id = u.id), 'calls', (select coalesce(sum(m.calls), 0) from public.market_usage m where m.user_id = u.id and m.slot > now() - interval '24 hours')) order by u.created_at), '[]')
    from auth.users u left join public.user_access a on a.user_id = u.id);
end $$;
create or replace function public.admin_set_access(p_user uuid, p_role text, p_status text, p_alerts boolean, p_mail boolean, p_until date, p_note text) returns void language plpgsql security definer set search_path = '' as $$
declare mail text; o public.user_access; n public.user_access;
begin
  perform public.admin_guard();
  select u.email into mail from auth.users u where u.id = p_user;
  if mail is null then raise exception 'Dieses Konto gibt es nicht mehr.' using errcode = 'P0002'; end if;
  if p_user = auth.uid() and p_role <> 'admin' then raise exception 'SELBST' using errcode = 'P0001'; end if; -- damit immer ein Admin bleibt
  if p_role = 'admin' and (p_status <> 'active' or p_until is not null) then raise exception 'ADMIN_AKTIV' using errcode = 'P0001'; end if;
  select * into o from public.user_access where user_id = p_user;
  insert into public.user_access as a (user_id, role, status, alerts, mail, until, note) values (p_user, p_role, p_status, p_alerts, p_mail, p_until, coalesce(p_note, ''))
  on conflict (user_id) do update set role = excluded.role, status = excluded.status, alerts = excluded.alerts, mail = excluded.mail, until = excluded.until, note = excluded.note, updated_at = clock_timestamp() returning * into n;
  perform public.admin_write_log('rechte', mail, concat_ws(', ',
    case when coalesce(o.role, 'user') <> n.role then 'Rolle: ' || case n.role when 'admin' then 'Admin' else 'Nutzer' end end,
    case when coalesce(o.status, 'active') <> n.status then 'Zugang: ' || case n.status when 'active' then 'aktiv' when 'readonly' then 'nur lesen' else 'gesperrt' end end,
    case when coalesce(o.alerts, true) <> n.alerts then 'Kursalarme: ' || case when n.alerts then 'ja' else 'nein' end end,
    case when coalesce(o.mail, true) <> n.mail then 'E-Mail: ' || case when n.mail then 'ja' else 'nein' end end,
    case when o.until is distinct from n.until then 'Zugang bis: ' || coalesce(to_char(n.until, 'DD.MM.YYYY'), 'unbegrenzt') end,
    case when coalesce(o.note, '') <> n.note then 'Notiz geändert' end));
end $$;
create or replace function public.admin_invites() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return (select coalesce(jsonb_agg(jsonb_build_object('hash', i.hash, 'code', i.code, 'note', i.note, 'max_uses', i.max_uses, 'used', i.used, 'expires_at', i.expires_at, 'created_at', i.created_at) order by i.created_at desc), '[]')
    from (select * from public.invite_codes order by created_at desc limit 100) i);
end $$;
create or replace function public.admin_new_invite(p_uses int, p_days int, p_note text) returns text language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  perform public.admin_guard();
  if p_uses not between 1 and 100 or p_days not between 1 and 365 then raise exception 'Unzulässiger Wert' using errcode = '23514'; end if;
  c := public.new_invite(p_uses, p_days, left(coalesce(p_note, ''), 100));
  perform public.admin_write_log('einladung', coalesce(p_note, ''), format('%s Konten, %s Tage', p_uses, p_days));
  return c;
end $$;
create or replace function public.admin_end_invite(p_hash text) returns void language plpgsql security definer set search_path = '' as $$
declare n text;
begin
  perform public.admin_guard();
  update public.invite_codes set expires_at = now() where hash = p_hash and expires_at > now() returning note into n;
  if found then perform public.admin_write_log('einladung-beendet', n, ''); end if;
end $$;
create or replace function public.admin_settings() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard(); return (select to_jsonb(s) - 'only_row' from public.app_settings s);
end $$;
create or replace function public.admin_save_settings(p_signup boolean, p_notice text, p_imprint text) returns void language plpgsql security definer set search_path = '' as $$
declare o public.app_settings;
begin
  perform public.admin_guard();
  select * into o from public.app_settings;
  update public.app_settings set signup_open = p_signup, notice = trim(p_notice), imprint = trim(p_imprint) where only_row;
  perform public.admin_write_log('einstellungen', '', concat_ws(', ', case when o.signup_open <> p_signup then case when p_signup then 'Registrierung geöffnet' else 'Registrierung geschlossen' end end,
    case when o.notice <> trim(p_notice) then case when trim(p_notice) = '' then 'Mitteilung entfernt' else 'Mitteilung geändert' end end, case when o.imprint <> trim(p_imprint) then 'Impressum geändert' end));
end $$;
create or replace function public.admin_system() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'runs', (select coalesce(jsonb_agg(jsonb_build_object('at', r.at, 'result', r.result) order by r.id desc), '[]') from (select * from public.alert_runs order by id desc limit 10) r),
    'sources', (select coalesce(jsonb_agg(to_jsonb(s) order by s.source), '[]') from public.source_status s),
    'errors', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select e.message, e.page, max(e.version) as version, count(*) as n, count(distinct e.user_id) as users, max(e.at) as at from public.client_errors e group by e.message, e.page order by max(e.at) desc limit 30) x),
    'tables', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select c.relname as name, pg_total_relation_size(c.oid) as bytes from pg_catalog.pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 2 desc limit 6) x));
end $$;
create or replace function public.admin_journal() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return (select coalesce(jsonb_agg(to_jsonb(l) order by l.id desc), '[]') from (select * from public.admin_log order by id desc limit 100) l);
end $$;
-- Vor Passwort setzen und Löschen fragt der Kursdienst mit dem Token des Admins hier nach. Eigene und andere Adminkonten sind ausgenommen.
create or replace function public.admin_claim(p_action text, p_user uuid) returns text language plpgsql security definer set search_path = '' as $$
declare mail text;
begin
  perform public.admin_guard();
  if p_action not in ('passwort', 'loeschen') then raise exception 'Unbekannte Aktion' using errcode = '23514'; end if;
  if p_user = auth.uid() or exists (select 1 from public.user_access a where a.user_id = p_user and a.role = 'admin') then raise exception 'SELBST' using errcode = 'P0001'; end if;
  select u.email into mail from auth.users u where u.id = p_user;
  if mail is null then raise exception 'Dieses Konto gibt es nicht mehr.' using errcode = 'P0002'; end if;
  perform public.admin_write_log(p_action, mail, '');
  return mail;
end $$;

-- ---------- Zugriffsrechte ----------
do $$
declare t text; f record;
begin
  foreach t in array array['user_access', 'app_settings', 'admin_log'] loop
    execute format('alter table public.%I enable row level security', t); -- ohne Leseregel: nur über die Funktionen oben
    execute format('drop policy if exists mfa_gate on public.%I', t);
    execute format('create policy mfa_gate on public.%I as restrictive for all to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  for f in select p.oid::regprocedure as sig, p.proname as name from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
           and (p.proname like 'admin\_%' or p.proname in ('my_status', 'is_admin', 'code_at', 'my_access', 'public_info', 'mail_allowed', 'guard_write', 'guard_alert_right', 'new_invite')) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    -- Jede dieser Funktionen prüft selbst, ob ein Admin mit frischem Code fragt.
    if f.name in ('admin_overview', 'admin_users', 'admin_set_access', 'admin_invites', 'admin_new_invite', 'admin_end_invite', 'admin_settings', 'admin_save_settings', 'admin_system', 'admin_journal', 'admin_claim', 'my_status', 'my_access', 'public_info') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
grant execute on function public.public_info() to anon;
grant select on public.user_access to service_role;
grant execute on function public.mail_allowed(uuid), public.my_status() to service_role;
