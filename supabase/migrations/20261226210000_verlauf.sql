-- StockWatch 4.2: Änderungsverlauf für Buchungen und sparsamer Abgleich zwischen Geräten.
-- Ergänzt nur Neues, verändert keine Aktien und keine Buchungen. Kann gefahrlos mehrfach ausgeführt werden.

create table if not exists public.transaction_log (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references auth.users (id) on delete cascade,
  transaction_id uuid not null,
  action         text not null check (action in ('update', 'delete')),
  security       jsonb not null,
  -- alle Werte als Text, damit keine Nachkommastelle verloren geht
  before         jsonb not null,
  after          jsonb,
  at             timestamptz not null default clock_timestamp()
);
create index if not exists transaction_log_user on public.transaction_log (user_id, at desc);

create or replace function public.row_text(p jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_object_agg(key, value) from jsonb_each_text(p);
$$;
create or replace function public.log_transaction() returns trigger language plpgsql security definer set search_path = '' as $$
declare s jsonb;
begin
  if tg_op = 'UPDATE' and to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then return null; end if;
  -- Wird die ganze Aktie gelöscht, hat log_security_delete die Buchungen schon festgehalten.
  select jsonb_build_object('symbol', x.symbol, 'name', x.name, 'currency', x.currency, 'exchange', x.exchange) into s from public.securities x where x.id = old.security_id;
  if s is null then return null; end if;
  insert into public.transaction_log (user_id, transaction_id, action, security, before, after)
  values (old.user_id, old.id, lower(tg_op), s, public.row_text(to_jsonb(old)), case when tg_op = 'UPDATE' then public.row_text(to_jsonb(new)) end);
  return null;
end $$;
create or replace function public.log_security_delete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Beim Löschen des ganzen Kontos wird nichts festgehalten.
  if exists (select 1 from auth.users where id = old.user_id) then
    insert into public.transaction_log (user_id, transaction_id, action, security, before)
    select t.user_id, t.id, 'delete', jsonb_build_object('symbol', old.symbol, 'name', old.name, 'currency', old.currency, 'exchange', old.exchange), public.row_text(to_jsonb(t))
    from public.transactions t where t.security_id = old.id;
  end if;
  return old;
end $$;
create or replace trigger log_changes after update or delete on public.transactions for each row execute function public.log_transaction();
create or replace trigger log_changes before delete on public.securities for each row execute function public.log_security_delete();

-- Kennung des Datenstands. Geräte laden Aktien und Buchungen nur neu, wenn sie sich geändert hat.
create or replace function public.depot_version() returns text language sql stable security invoker set search_path = '' as $$
  select concat_ws('|', (select count(*) || '/' || coalesce(sum(extract(epoch from updated_at)), 0) from public.securities where user_id = auth.uid()),
                        (select count(*) || '/' || coalesce(sum(extract(epoch from updated_at)), 0) from public.transactions where user_id = auth.uid()));
$$;

create or replace function public.delete_all_data() returns void language sql security invoker set search_path = '' as $$
  delete from public.securities where user_id = auth.uid();
  delete from public.tax_years where user_id = auth.uid();
  delete from public.user_settings where user_id = auth.uid();
  delete from public.transaction_log where user_id = auth.uid();
$$;

alter table public.transaction_log enable row level security;
drop policy if exists own_rows on public.transaction_log;
create policy own_rows on public.transaction_log for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.transaction_log from anon, authenticated;
-- Einträge entstehen nur durch die Datenbank selbst und lassen sich nicht nachträglich ändern.
grant select, delete on public.transaction_log to authenticated;
revoke execute on function public.row_text(jsonb), public.log_transaction(), public.log_security_delete(), public.depot_version(), public.delete_all_data() from public, anon, authenticated;
grant execute on function public.depot_version(), public.delete_all_data() to authenticated;
