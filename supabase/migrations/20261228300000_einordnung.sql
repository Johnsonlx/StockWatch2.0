-- StockWatch 5.6: eigene Einordnung (Branche, Land, Anlageklasse) und Zielgewichte je Aktie.
-- Ergänzt nur vier leere Spalten. Buchungen und vorhandene Werte bleiben unverändert. Kann gefahrlos mehrfach ausgeführt werden.

-- leer = der Vorschlag der Kursquelle gilt
alter table public.securities add column if not exists sector text check (length(sector) between 1 and 40);
alter table public.securities add column if not exists country text check (country ~ '^[A-Z]{2}$' or country in ('mixed', 'other'));
alter table public.securities add column if not exists asset_class text check (length(asset_class) between 1 and 40);
-- Zielanteil in Prozent, leer = kein Ziel
alter table public.securities add column if not exists target_weight numeric check (target_weight between 0 and 100);

-- Wie bisher, zusätzlich mit den vier neuen Angaben. Vorhandenes hat weiter Vorrang.
create or replace function public.import_data(p_securities jsonb, p_transactions jsonb, p_more jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
  started timestamptz := clock_timestamp();
  n_sec int; n_tx int; n_cash int := 0; n_plan int := 0; n int;
  depot_of jsonb := '{}'; r record; d uuid; p uuid;
begin
  if me is null then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  insert into public.securities (symbol, name, currency, exchange, watched, sell_target, buy_target, note, sector, country, asset_class, target_weight)
  select x.symbol, x.name, x.currency, coalesce(x.exchange, ''), coalesce(x.watched, false), x.sell_target, x.buy_target, coalesce(x.note, ''), x.sector, x.country, x.asset_class, x.target_weight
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
        'watched', s.watched, 'sell_target', s.sell_target::text, 'buy_target', s.buy_target::text, 'note', s.note,
        'sector', s.sector, 'country', s.country, 'asset_class', s.asset_class, 'target_weight', s.target_weight::text) order by s.id)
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
