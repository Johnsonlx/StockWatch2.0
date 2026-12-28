-- StockWatch 5.5: mehrere Depots, Verrechnungskonto und Sparpläne.
-- Alle vorhandenen Buchungen kommen in „Hauptdepot“, ihre Werte bleiben unverändert. Kann gefahrlos mehrfach ausgeführt werden.

-- ---------- Tabellen ----------
create table if not exists public.depots (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 60),
  is_main    boolean not null default false,
  archived   boolean not null default false,
  -- Verrechnungskonto ab diesem Tag, leer = ausgeschaltet
  cash_since date check (cash_since between date '1970-01-01' and date '2100-01-01'),
  import_ref text check (length(import_ref) <= 200),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (id, user_id),
  unique (user_id, import_ref),
  check (not (is_main and archived))
);
create unique index if not exists depots_one_main on public.depots (user_id) where is_main;
create unique index if not exists depots_name on public.depots (user_id, lower(trim(name)));

-- Von Hand erfasste Bewegungen in EUR. Käufe, Verkäufe und Dividenden wirken automatisch und stehen nur in transactions.
create table if not exists public.cash_entries (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid(),
  depot_id   uuid not null,
  kind       text not null check (kind in ('deposit', 'withdrawal', 'interest', 'fee')),
  entry_date date not null check (entry_date between date '1970-01-01' and current_date + 1),
  amount     numeric not null check (amount > 0 and amount < 1e12),
  tax        numeric not null default 0 check (tax >= 0),
  note       text not null default '' check (length(note) <= 1000),
  import_ref text check (length(import_ref) <= 200),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key (depot_id, user_id) references public.depots (id, user_id) on delete cascade,
  unique (user_id, import_ref),
  check (tax = 0 or (kind = 'interest' and tax <= amount))
);
create index if not exists cash_entries_user on public.cash_entries (user_id, entry_date);

create table if not exists public.savings_plans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid(),
  security_id uuid not null,
  depot_id    uuid not null,
  amount      numeric not null check (amount > 0 and amount < 1e9),
  fee         numeric not null default 0 check (fee >= 0),
  rhythm      text not null check (rhythm in ('week', 'two_weeks', 'month', 'two_months', 'quarter', 'half_year')),
  start_date  date not null check (start_date between date '1970-01-01' and date '2100-01-01'),
  end_date    date check (end_date >= start_date),
  active      boolean not null default true,
  import_ref  text check (length(import_ref) <= 200),
  created_at  timestamptz not null default clock_timestamp(),
  updated_at  timestamptz not null default clock_timestamp(),
  foreign key (security_id, user_id) references public.securities (id, user_id) on delete cascade,
  foreign key (depot_id, user_id) references public.depots (id, user_id) on delete cascade,
  unique (id, user_id),
  unique (user_id, import_ref),
  check (fee < amount)
);

-- ---------- Buchungen: Depot und Übertrag ----------
alter table public.transactions add column if not exists depot_id uuid;
alter table public.transactions add column if not exists to_depot_id uuid;

create or replace function public.main_depot(p_user uuid) returns uuid language plpgsql security invoker set search_path = '' as $$
declare d uuid;
begin
  select id into d from public.depots where user_id = p_user and is_main;
  if d is null then
    insert into public.depots (user_id, name, is_main) values (p_user, 'Hauptdepot', true) on conflict do nothing;
    select id into d from public.depots where user_id = p_user and is_main;
  end if;
  return d;
end $$;
create or replace function public.my_main_depot() returns uuid language sql security invoker set search_path = '' as $$
  select public.main_depot(auth.uid());
$$;

-- Bestehende Buchungen zuordnen. Die Trigger ruhen dabei, damit weder Änderungsdatum noch Änderungsverlauf berührt werden.
do $$
begin
  if exists (select 1 from public.transactions where depot_id is null) then
    alter table public.transactions disable trigger user;
    update public.transactions t set depot_id = m.id
      from (select u.user_id, public.main_depot(u.user_id) as id from (select distinct user_id from public.transactions where depot_id is null) u) m
      where m.user_id = t.user_id and t.depot_id is null;
    alter table public.transactions enable trigger user;
  end if;
end $$;
alter table public.transactions alter column depot_id set not null;

do $$
declare c record;
begin
  -- Die alten Regeln kennen den Übertrag nicht.
  for c in select conname from pg_catalog.pg_constraint where conrelid = 'public.transactions'::regclass and contype = 'c' and pg_catalog.pg_get_constraintdef(oid) like '%''split''%' loop
    execute format('alter table public.transactions drop constraint %I', c.conname);
  end loop;
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'transactions_depot') then
    alter table public.transactions add constraint transactions_depot foreign key (depot_id, user_id) references public.depots (id, user_id) on delete cascade;
    alter table public.transactions add constraint transactions_to_depot foreign key (to_depot_id, user_id) references public.depots (id, user_id) on delete cascade;
    alter table public.transactions add constraint transactions_id_user unique (id, user_id);
  end if;
end $$;
alter table public.transactions add constraint transactions_kinds check (kind in ('buy', 'sell', 'dividend', 'split', 'transfer'));
alter table public.transactions add constraint transactions_fields check (case kind
  when 'split'    then ratio is not null and quantity is null and price is null and amount is null and fee = 0 and tax = 0
  when 'dividend' then amount is not null and quantity is null and price is null and ratio is null
  when 'transfer' then quantity is not null and price is null and amount is null and ratio is null and fee = 0 and tax = 0
  else quantity is not null and price is not null and amount is null and ratio is null end);
alter table public.transactions drop constraint if exists transactions_target;
alter table public.transactions add constraint transactions_target check ((kind = 'transfer') = (to_depot_id is not null) and to_depot_id is distinct from depot_id);

create or replace function public.fill_depot() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.depot_id is null then new.depot_id := public.main_depot(new.user_id); end if;
  return new;
end $$;
create or replace trigger fill_depot before insert on public.transactions for each row execute function public.fill_depot();
create or replace trigger fill_depot before insert on public.cash_entries for each row execute function public.fill_depot();
create or replace trigger touch before update on public.depots for each row execute function public.touch_row();
create or replace trigger touch before update on public.cash_entries for each row execute function public.touch_row();
create or replace trigger touch before update on public.savings_plans for each row execute function public.touch_row();

-- Der Bestand darf in keinem Depot jemals negativ werden. Reihenfolge wie in src/core/ledger.ts, Splits gelten für alle Depots.
create or replace function public.check_holdings() returns trigger language plpgsql set search_path = '' as $$
declare
  held numeric; t record; d uuid;
  s uuid := coalesce(new.security_id, old.security_id);
begin
  for d in select distinct x.depot_id from public.transactions x where x.security_id = s and x.kind in ('sell', 'transfer') loop
    held := 0;
    for t in
      select kind, quantity, ratio, trade_date, depot_id from public.transactions
      where security_id = s and (depot_id = d or to_depot_id = d or kind = 'split')
      order by trade_date, case kind when 'split' then 0 when 'buy' then 1 when 'transfer' then 2 when 'sell' then 3 else 4 end,
               trade_time nulls first, created_at, id
    loop
      if t.kind = 'split' then held := held * t.ratio;
      elsif t.kind = 'buy' or (t.kind = 'transfer' and t.depot_id <> d) then held := held + t.quantity;
      elsif t.kind in ('sell', 'transfer') then
        if t.quantity > held then
          raise exception 'OVERSOLD' using errcode = 'P0001',
            detail = format('%s|%s|%s', t.trade_date, t.quantity, trim_scale(held));
        end if;
        held := held - t.quantity;
      end if;
    end loop;
  end loop;
  return null;
end $$;

-- Erledigte Termine eines Sparplans. Wird die Buchung gelöscht, ist der Termin wieder offen.
create table if not exists public.plan_runs (
  plan_id        uuid not null,
  due_date       date not null,
  user_id        uuid not null default auth.uid(),
  status         text not null check (status in ('booked', 'skipped')),
  transaction_id uuid,
  created_at     timestamptz not null default clock_timestamp(),
  primary key (plan_id, due_date),
  foreign key (plan_id, user_id) references public.savings_plans (id, user_id) on delete cascade,
  foreign key (transaction_id, user_id) references public.transactions (id, user_id) on delete cascade,
  check ((status = 'booked') = (transaction_id is not null))
);
create index if not exists plan_runs_user on public.plan_runs (user_id);
create index if not exists plan_runs_transaction on public.plan_runs (transaction_id);

-- ---------- Funktionen ----------
create or replace function public.record_transaction(p_security jsonb, p_transaction jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare sid uuid;
begin
  insert into public.securities (symbol, name, currency, exchange)
  values (p_security->>'symbol', p_security->>'name', p_security->>'currency', coalesce(p_security->>'exchange', ''))
  on conflict (user_id, symbol) do nothing;
  select id into strict sid from public.securities where user_id = auth.uid() and symbol = p_security->>'symbol';
  insert into public.transactions (id, security_id, depot_id, to_depot_id, kind, trade_date, trade_time, quantity, price, amount, ratio, currency, fx_rate, fee, tax, note)
  select x.id, sid, x.depot_id, x.to_depot_id, x.kind, x.trade_date, x.trade_time, x.quantity, x.price, x.amount, x.ratio, x.currency, x.fx_rate,
         coalesce(x.fee, 0), coalesce(x.tax, 0), coalesce(x.note, '')
  from jsonb_populate_record(null::public.transactions, p_transaction) x
  on conflict (id) do nothing;
  return sid;
end $$;
-- Kauf aus einem Sparplan und erledigter Termin in einem Schritt. Ist der Termin schon erledigt, etwa auf einem
-- anderen Gerät, wird nichts gebucht und false gemeldet.
create or replace function public.book_plan(p_plan uuid, p_due date, p_security jsonb, p_transaction jsonb) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.savings_plans where id = p_plan and user_id = auth.uid() for update;
  if not found then raise exception 'Diesen Sparplan gibt es nicht mehr.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.plan_runs where plan_id = p_plan and due_date = p_due) then return false; end if;
  perform public.record_transaction(p_security, p_transaction);
  insert into public.plan_runs (plan_id, due_date, status, transaction_id) values (p_plan, p_due, 'booked', (p_transaction->>'id')::uuid);
  return true;
end $$;

-- Import und Wiederherstellung: ganz oder gar nicht, beliebig oft wiederholbar.
-- p_more enthält aus einer Sicherung Depots, Kontobewegungen und Sparpläne. Vorhandenes hat Vorrang.
drop function if exists public.import_data(jsonb, jsonb);
create or replace function public.import_data(p_securities jsonb, p_transactions jsonb, p_more jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
  started timestamptz := clock_timestamp();
  n_sec int; n_tx int; n_cash int := 0; n_plan int := 0; n int;
  depot_of jsonb := '{}'; r record; d uuid; p uuid;
begin
  if me is null then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  insert into public.securities (symbol, name, currency, exchange, watched, sell_target, buy_target, note)
  select x.symbol, x.name, x.currency, coalesce(x.exchange, ''), coalesce(x.watched, false), x.sell_target, x.buy_target, coalesce(x.note, '')
  from jsonb_populate_recordset(null::public.securities, p_securities) x
  on conflict (user_id, symbol) do nothing;
  get diagnostics n_sec = row_count;

  -- Depot der Sicherung -> eigenes Depot: dieselbe Kennung, sonst Hauptdepot, sonst gleicher Name, sonst neu
  for r in select v->>'ref' as ref, v->>'name' as name, (v->>'main')::boolean as main, (v->>'archived')::boolean as archived, (v->>'cash_since')::date as cash_since
           from jsonb_array_elements(coalesce(p_more->'depots', '[]')) v loop
    select id into d from public.depots where user_id = me and (id::text = r.ref or import_ref = r.ref);
    if d is null and r.main then
      d := public.main_depot(me);
      -- noch unbenutzt: Name und Konto aus der Sicherung übernehmen
      if not exists (select 1 from public.transactions where user_id = me) and not exists (select 1 from public.cash_entries where user_id = me)
        and not exists (select 1 from public.depots where user_id = me and id <> d and lower(trim(name)) = lower(trim(r.name))) then
        update public.depots set name = r.name, cash_since = r.cash_since, import_ref = coalesce(import_ref, r.ref) where id = d;
      end if;
    end if;
    if d is null then select id into d from public.depots where user_id = me and lower(trim(name)) = lower(trim(r.name)); end if;
    if d is null then
      insert into public.depots (name, archived, cash_since, import_ref) values (r.name, r.archived, r.cash_since, r.ref) returning id into d;
    end if;
    depot_of := depot_of || jsonb_build_object(r.ref, d);
  end loop;

  insert into public.transactions (id, security_id, depot_id, to_depot_id, kind, trade_date, trade_time, quantity, price, amount, ratio, currency, fx_rate, fee, tax, note, import_ref, created_at)
  select gen_random_uuid(), s.id, coalesce((depot_of->>(i.v->>'depot'))::uuid, x.depot_id), coalesce((depot_of->>(i.v->>'to_depot'))::uuid, x.to_depot_id),
         x.kind, x.trade_date, x.trade_time, x.quantity, x.price, x.amount, x.ratio, x.currency, x.fx_rate,
         coalesce(x.fee, 0), coalesce(x.tax, 0), coalesce(x.note, ''), x.import_ref, started + i.n * interval '1 microsecond'
  from jsonb_array_elements(p_transactions) with ordinality i(v, n)
  cross join lateral jsonb_populate_record(null::public.transactions, i.v) x
  left join public.securities s on s.user_id = me and s.symbol = i.v->>'symbol'
  where not exists (
    select 1 from public.transactions o
    where o.user_id = me and (o.import_ref = x.import_ref or 'tx:' || o.id::text = x.import_ref))
  on conflict (user_id, import_ref) do nothing;
  get diagnostics n_tx = row_count;

  insert into public.cash_entries (depot_id, kind, entry_date, amount, tax, note, import_ref, created_at)
  select (depot_of->>(i.v->>'depot'))::uuid, x.kind, x.entry_date, x.amount, coalesce(x.tax, 0), coalesce(x.note, ''), x.import_ref, started + i.n * interval '1 microsecond'
  from jsonb_array_elements(coalesce(p_more->'cash', '[]')) with ordinality i(v, n)
  cross join lateral jsonb_populate_record(null::public.cash_entries, i.v) x
  where not exists (select 1 from public.cash_entries o where o.user_id = me and (o.import_ref = x.import_ref or 'cash:' || o.id::text = x.import_ref))
  on conflict (user_id, import_ref) do nothing;
  get diagnostics n_cash = row_count;

  for r in select i.v, x.* from jsonb_array_elements(coalesce(p_more->'plans', '[]')) i(v) cross join lateral jsonb_populate_record(null::public.savings_plans, i.v) x loop
    select id into p from public.savings_plans where user_id = me and (import_ref = r.import_ref or 'plan:' || id::text = r.import_ref);
    if p is null then
      insert into public.savings_plans (security_id, depot_id, amount, fee, rhythm, start_date, end_date, active, import_ref)
      select s.id, (depot_of->>(r.v->>'depot'))::uuid, r.amount, r.fee, r.rhythm, r.start_date, r.end_date, r.active, r.import_ref
      from public.securities s where s.user_id = me and s.symbol = r.v->>'symbol' returning id into p;
      n_plan := n_plan + 1;
    end if;
    insert into public.plan_runs (plan_id, due_date, status, transaction_id)
    select p, (q->>'due')::date, q->>'status', o.id from jsonb_array_elements(coalesce(r.v->'runs', '[]')) q
    left join public.transactions o on o.user_id = me and (o.import_ref = q->>'tx' or 'tx:' || o.id::text = q->>'tx')
    where q->>'status' = 'skipped' or o.id is not null
    on conflict (plan_id, due_date) do nothing;
  end loop;
  return jsonb_build_object('securities', n_sec, 'transactions', n_tx, 'skipped', jsonb_array_length(p_transactions) - n_tx, 'cash', n_cash, 'plans', n_plan);
end $$;

-- Derselbe Inhalt wie „Sicherung herunterladen“ (src/core/transfer.ts, makeBackup).
create or replace function public.build_backup(p_user uuid) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'format', 'stockwatch-backup', 'version', 4,
    'exported', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'depots', coalesce((select jsonb_agg(jsonb_build_object('ref', coalesce(d.import_ref, d.id::text), 'name', d.name, 'main', d.is_main, 'archived', d.archived, 'cash_since', d.cash_since::text) order by d.created_at, d.id)
      from public.depots d where d.user_id = p_user), '[]'),
    'securities', coalesce((select jsonb_agg(jsonb_build_object('symbol', s.symbol, 'name', s.name, 'currency', s.currency, 'exchange', s.exchange,
        'watched', s.watched, 'sell_target', s.sell_target::text, 'buy_target', s.buy_target::text, 'note', s.note) order by s.id)
      from public.securities s where s.user_id = p_user), '[]'),
    'transactions', coalesce((select jsonb_agg(jsonb_build_object('symbol', s.symbol, 'import_ref', coalesce(t.import_ref, 'tx:' || t.id::text),
        'depot', coalesce(d.import_ref, d.id::text), 'to_depot', coalesce(o.import_ref, o.id::text), 'kind', t.kind,
        'trade_date', t.trade_date::text, 'trade_time', t.trade_time::text, 'quantity', t.quantity::text, 'price', t.price::text, 'amount', t.amount::text, 'ratio', t.ratio::text,
        'currency', t.currency, 'fx_rate', t.fx_rate::text, 'fee', t.fee::text, 'tax', t.tax::text, 'note', t.note)
        order by t.trade_date, case t.kind when 'split' then 0 when 'buy' then 1 when 'transfer' then 2 when 'sell' then 3 else 4 end, t.trade_time nulls first, t.created_at, t.id)
      from public.transactions t join public.securities s on s.id = t.security_id join public.depots d on d.id = t.depot_id left join public.depots o on o.id = t.to_depot_id where t.user_id = p_user), '[]'),
    'cash', coalesce((select jsonb_agg(jsonb_build_object('import_ref', coalesce(c.import_ref, 'cash:' || c.id::text), 'depot', coalesce(d.import_ref, d.id::text), 'kind', c.kind,
        'entry_date', c.entry_date::text, 'amount', c.amount::text, 'tax', c.tax::text, 'note', c.note) order by c.entry_date, c.created_at, c.id)
      from public.cash_entries c join public.depots d on d.id = c.depot_id where c.user_id = p_user), '[]'),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('import_ref', coalesce(p.import_ref, 'plan:' || p.id::text), 'symbol', s.symbol, 'depot', coalesce(d.import_ref, d.id::text),
        'amount', p.amount::text, 'fee', p.fee::text, 'rhythm', p.rhythm, 'start_date', p.start_date::text, 'end_date', p.end_date::text, 'active', p.active,
        'runs', coalesce((select jsonb_agg(jsonb_build_object('due', r.due_date::text, 'status', r.status, 'tx', coalesce(t.import_ref, 'tx:' || t.id::text)) order by r.due_date)
          from public.plan_runs r left join public.transactions t on t.id = r.transaction_id where r.plan_id = p.id), '[]')) order by p.created_at, p.id)
      from public.savings_plans p join public.securities s on s.id = p.security_id join public.depots d on d.id = p.depot_id where p.user_id = p_user), '[]'),
    'extras', jsonb_build_object(
      'prefs', coalesce((select u.prefs from public.user_settings u where u.user_id = p_user), '{}'),
      'alert_email', (select u.alert_email from public.user_settings u where u.user_id = p_user),
      'tax_years', coalesce((select jsonb_agg(jsonb_build_object('year', y.year, 'allowance', trim_scale(y.allowance)::text, 'external', trim_scale(y.external)::text,
          'bank_used', trim_scale(y.bank_used)::text, 'orders', trim_scale(y.orders)::text, 'foreign_tax', trim_scale(y.foreign_tax)::text, 'note', y.note) order by y.year)
        from public.tax_years y where y.user_id = p_user), '[]'),
      'alerts', coalesce((select jsonb_agg(jsonb_build_object('symbol', s.symbol, 'kind', a.kind, 'price', a.price::text, 'enabled', a.enabled) order by a.created_at)
        from public.alerts a join public.securities s on s.id = a.security_id where a.user_id = p_user), '[]')));
$$;
-- Ein Depot nur mit Verrechnungskonto wird jetzt auch gesichert.
create or replace function public.weekly_backup() returns int language plpgsql security invoker set search_path = '' as $$
declare u uuid; p jsonb; n int := 0;
begin
  for u in select user_id from (select user_id from public.securities union select user_id from public.cash_entries) s
           where not exists (select 1 from public.backups b where b.user_id = s.user_id and b.created_at > now() - interval '6 days') loop
    p := public.build_backup(u);
    insert into public.backups (user_id, securities, transactions, bytes, payload)
    values (u, jsonb_array_length(p->'securities'), jsonb_array_length(p->'transactions'), octet_length(p::text), p);
    delete from public.backups b where b.user_id = u and b.id not in (select x.id from public.backups x where x.user_id = u order by x.created_at desc, x.id desc limit 8);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.depot_version() returns text language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.mfa_ok() then raise exception 'MFA_REQUIRED' using errcode = 'P0001'; end if;
  return concat_ws('|', (select count(*) || '/' || coalesce(sum(extract(epoch from updated_at)), 0) from public.securities where user_id = auth.uid()),
                        (select count(*) || '/' || coalesce(sum(extract(epoch from updated_at)), 0) from public.transactions where user_id = auth.uid()),
                        (select count(*) || '/' || coalesce(sum(extract(epoch from updated_at)), 0) from public.depots where user_id = auth.uid()),
                        (select count(*) || '/' || coalesce(sum(extract(epoch from updated_at)), 0) from public.cash_entries where user_id = auth.uid()),
                        (select count(*) || '/' || coalesce(sum(extract(epoch from updated_at)), 0) from public.savings_plans where user_id = auth.uid()),
                        (select count(*) || '/' || coalesce(sum(extract(epoch from created_at)), 0) from public.plan_runs where user_id = auth.uid()));
end $$;

-- Wie bisher, beim Löschen des ganzen Kontos wird aber auch hier nichts festgehalten.
create or replace function public.log_transaction() returns trigger language plpgsql security definer set search_path = '' as $$
declare s jsonb;
begin
  if tg_op = 'UPDATE' and to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then return null; end if;
  if not exists (select 1 from auth.users where id = old.user_id) then return null; end if;
  -- Wird die ganze Aktie gelöscht, hat log_security_delete die Buchungen schon festgehalten.
  select jsonb_build_object('symbol', x.symbol, 'name', x.name, 'currency', x.currency, 'exchange', x.exchange) into s from public.securities x where x.id = old.security_id;
  if s is null then return null; end if;
  insert into public.transaction_log (user_id, transaction_id, action, security, before, after)
  values (old.user_id, old.id, lower(tg_op), s, public.row_text(to_jsonb(old)), case when tg_op = 'UPDATE' then public.row_text(to_jsonb(new)) end);
  return null;
end $$;

-- Depots lassen sich nur archivieren. Entfernt werden sie allein durch „Alle Daten löschen“.
create or replace function public.drop_my_depots() returns void language sql security definer set search_path = '' as $$
  delete from public.depots where user_id = auth.uid() and public.mfa_ok();
$$;
create or replace function public.delete_all_data() returns void language sql security invoker set search_path = '' as $$
  delete from public.securities where user_id = auth.uid();
  delete from public.tax_years where user_id = auth.uid();
  delete from public.user_settings where user_id = auth.uid();
  delete from public.transaction_log where user_id = auth.uid();
  delete from public.alert_events where user_id = auth.uid();
  delete from public.backups where user_id = auth.uid();
  select public.drop_my_depots();
$$;

-- ---------- Zugriffsrechte ----------
do $$
declare t text;
begin
  foreach t in array array['depots', 'cash_entries', 'savings_plans', 'plan_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('create policy own_rows on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('drop policy if exists mfa_gate on public.%I', t);
    execute format('create policy mfa_gate on public.%I as restrictive for all to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select, insert, update on public.depots to authenticated;
grant select, insert, update, delete on public.cash_entries, public.savings_plans to authenticated;
grant select, insert, delete on public.plan_runs to authenticated;
revoke execute on function public.main_depot(uuid), public.my_main_depot(), public.fill_depot(), public.check_holdings(), public.record_transaction(jsonb, jsonb), public.book_plan(uuid, date, jsonb, jsonb),
  public.import_data(jsonb, jsonb, jsonb), public.build_backup(uuid), public.weekly_backup(), public.depot_version(), public.log_transaction(), public.drop_my_depots(), public.delete_all_data() from public, anon, authenticated;
grant execute on function public.main_depot(uuid), public.my_main_depot(), public.record_transaction(jsonb, jsonb), public.book_plan(uuid, date, jsonb, jsonb), public.import_data(jsonb, jsonb, jsonb),
  public.depot_version(), public.drop_my_depots(), public.delete_all_data() to authenticated;
