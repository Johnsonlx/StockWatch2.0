-- StockWatch 5.12: Mengengrenzen je Konto und Begrenzung der Abrufe beim Kursdienst.
-- Legt nur Neues an. Aktien, Buchungen und Alarme bleiben unverändert. Kann gefahrlos mehrfach ausgeführt werden.

-- ---------- Mengengrenzen ----------
-- Weit über dem, was ein Depot braucht. Sie verhindern, dass ein Fehler oder ein fremdes Konto die Datenbank füllt.
-- Geprüft wird nur beim Anlegen: Vorhandenes bleibt immer erhalten und änderbar.
create or replace function public.guard_amount() returns trigger language plpgsql security definer set search_path = '' as $$
declare u uuid; n bigint;
begin
  for u in select distinct user_id from added loop
    execute format('select count(*) from public.%I where user_id = $1', tg_table_name) into n using u;
    if n > tg_argv[0]::bigint then raise exception 'Höchstens % % je Konto.', tg_argv[0], tg_argv[1] using errcode = '23514'; end if;
  end loop;
  return null;
end $$;
revoke execute on function public.guard_amount() from public, anon, authenticated;
create or replace trigger guard_amount after insert on public.securities    referencing new table as added for each statement execute function public.guard_amount('2000', 'Aktien');
create or replace trigger guard_amount after insert on public.transactions  referencing new table as added for each statement execute function public.guard_amount('50000', 'Buchungen');
create or replace trigger guard_amount after insert on public.alerts        referencing new table as added for each statement execute function public.guard_amount('1000', 'Alarme');
create or replace trigger guard_amount after insert on public.depots        referencing new table as added for each statement execute function public.guard_amount('50', 'Depots');
create or replace trigger guard_amount after insert on public.cash_entries  referencing new table as added for each statement execute function public.guard_amount('20000', 'Kontobewegungen');
create or replace trigger guard_amount after insert on public.savings_plans referencing new table as added for each statement execute function public.guard_amount('500', 'Sparpläne');
create or replace trigger guard_amount after insert on public.plan_runs     referencing new table as added for each statement execute function public.guard_amount('20000', 'Spartermine');

-- ---------- Abrufe beim Kursdienst ----------
-- Zähler je Konto und Minute. Nur der Kursdienst schreibt und liest ihn, nach einem Tag wird er gelöscht.
create table if not exists public.market_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  slot    timestamptz not null,
  calls   int not null,
  units   int not null,
  primary key (user_id, slot)
);
-- Wahr, solange das Konto innerhalb der Grenzen liegt: 300 Aufrufe und 10.000 Symbole je Minute, 20.000 Aufrufe je Tag.
create or replace function public.use_market(p_user uuid, p_units int) returns boolean language plpgsql security invoker set search_path = '' as $$
declare c int; n int;
begin
  insert into public.market_usage as m (user_id, slot, calls, units) values (p_user, date_trunc('minute', clock_timestamp()), 1, least(greatest(p_units, 1), 1000))
  on conflict (user_id, slot) do update set calls = m.calls + 1, units = m.units + excluded.units returning m.calls, m.units into c, n;
  if c = 1 then delete from public.market_usage m where m.user_id = p_user and m.slot < now() - interval '24 hours'; end if;
  return c <= 300 and n <= 10000 and (select sum(m.calls) from public.market_usage m where m.user_id = p_user and m.slot > now() - interval '24 hours') <= 20000;
end $$;

-- ---------- Zugriffsrechte ----------
alter table public.market_usage enable row level security;
drop policy if exists own_rows on public.market_usage;
create policy own_rows on public.market_usage for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists mfa_gate on public.market_usage;
create policy mfa_gate on public.market_usage as restrictive for all to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
revoke all on public.market_usage from anon, authenticated; -- für die App unsichtbar
grant select, insert, update, delete on public.market_usage to service_role;
revoke execute on function public.use_market(uuid, int) from public, anon, authenticated;
grant execute on function public.use_market(uuid, int) to service_role;
