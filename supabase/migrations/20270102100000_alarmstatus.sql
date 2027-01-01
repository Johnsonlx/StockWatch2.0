-- StockWatch 5.16: Alarme pausieren und je Alarm wählen, wie die Nachricht kommt.
-- Vorhandene Alarme bleiben unverändert: nicht pausiert, Nachrichtenweg wie im Konto eingestellt.
-- Gefahrlos mehrfach ausführbar.

alter table public.alerts add column if not exists paused boolean not null default false;
-- leer = Einstellung des Kontos (user_settings.alert_channel)
alter table public.alerts add column if not exists channel text check (channel in ('mail', 'push', 'both'));

-- Wie in 20261229100000_admin.sql, dazu: pausierte Alarme ruhen, eigener Nachrichtenweg geht vor.
create or replace function public.open_alerts() returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select a.id, a.kind, a.waiting, a.triggered_at, a.triggered_price, a.quote_at, a.mail_state, a.push_state, s.symbol, s.name, s.currency, case when coalesce(r.mail, true) then u.alert_email end as email, coalesce(a.channel, u.alert_channel, 'mail') as channel,
           coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)) from public.push_subscriptions p where p.user_id = a.user_id), '[]') as devices,
           case a.kind when 'buy' then s.buy_target when 'sell' then s.sell_target else a.price end as price_limit
    from public.alerts a join public.securities s on s.id = a.security_id left join public.user_settings u on u.user_id = a.user_id left join public.user_access r on r.user_id = a.user_id
    where a.enabled and not a.paused and (a.triggered_at is null or (a.mail_state in ('pending', 'failed') and a.mail_tries < 5))
      and coalesce(r.alerts and r.status <> 'blocked' and (r.until is null or r.until >= (now() at time zone 'Europe/Berlin')::date), true)
  ) x where x.price_limit is not null or x.triggered_at is not null;
$$;
-- Auch wenn während einer laufenden Prüfung pausiert wird, löst der Alarm nicht mehr aus.
create or replace function public.trigger_alert(p_id uuid, p_price numeric, p_quote_at timestamptz) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.alerts set triggered_at = clock_timestamp(), triggered_price = p_price, quote_at = p_quote_at, mail_state = 'pending', mail_error = null, mail_tries = 0, push_state = null
  where id = p_id and enabled and not paused and not waiting and triggered_at is null;
  if not found then return false; end if;
  perform public.log_alert(p_id, 'triggered', trim_scale(p_price)::text);
  return true;
end $$;

-- Sicherung und Wiederherstellung nehmen beide Angaben mit; ältere Sicherungen ohne sie bleiben lesbar.
create or replace function public.restore_extras(p_extras jsonb) returns void language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.user_settings (prefs, alert_email)
  values (coalesce(p_extras->'prefs', '{}'), p_extras->>'alert_email')
  on conflict (user_id) do update set prefs = excluded.prefs || public.user_settings.prefs, alert_email = coalesce(public.user_settings.alert_email, excluded.alert_email);
  insert into public.tax_years (year, allowance, external, bank_used, orders, foreign_tax, bank_loss_shares, bank_loss_other, note)
  select x.year, x.allowance, x.external, x.bank_used, x.orders, x.foreign_tax, x.bank_loss_shares, x.bank_loss_other, coalesce(x.note, '') from jsonb_populate_recordset(null::public.tax_years, coalesce(p_extras->'tax_years', '[]')) x
  on conflict (user_id, year) do nothing;
  insert into public.alerts (security_id, kind, price, enabled, waiting, paused, channel)
  select s.id, r.v->>'kind', (r.v->>'price')::numeric, (r.v->>'enabled')::boolean, true, coalesce((r.v->>'paused')::boolean, false), r.v->>'channel'
  from jsonb_array_elements(coalesce(p_extras->'alerts', '[]')) r(v)
  join public.securities s on s.user_id = auth.uid() and s.symbol = r.v->>'symbol'
  where not exists (select 1 from public.alerts a where a.security_id = s.id and a.kind = r.v->>'kind' and a.price is not distinct from (r.v->>'price')::numeric);
end $$;
create or replace function public.build_backup(p_user uuid) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'format', 'stockwatch-backup', 'version', 4,
    'exported', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'depots', coalesce((select jsonb_agg(jsonb_build_object('ref', coalesce(d.import_ref, d.id::text), 'name', d.name, 'main', d.is_main, 'archived', d.archived, 'cash_since', d.cash_since::text) order by d.created_at, d.id)
      from public.depots d where d.user_id = p_user), '[]'),
    'securities', coalesce((select jsonb_agg(jsonb_build_object('symbol', s.symbol, 'name', s.name, 'currency', s.currency, 'exchange', s.exchange,
        'watched', s.watched, 'sell_target', s.sell_target::text, 'buy_target', s.buy_target::text, 'note', s.note,
        'sector', s.sector, 'country', s.country, 'asset_class', s.asset_class, 'target_weight', s.target_weight::text, 'tax_class', s.tax_class) order by s.id)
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
          'bank_used', trim_scale(y.bank_used)::text, 'orders', trim_scale(y.orders)::text, 'foreign_tax', trim_scale(y.foreign_tax)::text,
          'bank_loss_shares', trim_scale(y.bank_loss_shares)::text, 'bank_loss_other', trim_scale(y.bank_loss_other)::text, 'note', y.note) order by y.year)
        from public.tax_years y where y.user_id = p_user), '[]'),
      'alerts', coalesce((select jsonb_agg(jsonb_build_object('symbol', s.symbol, 'kind', a.kind, 'price', a.price::text, 'enabled', a.enabled, 'paused', a.paused, 'channel', a.channel) order by a.created_at)
        from public.alerts a join public.securities s on s.id = a.security_id where a.user_id = p_user), '[]')));
$$;
