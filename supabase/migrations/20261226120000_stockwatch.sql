-- StockWatch 4: Buchungsjournal statt gespeicherter Endwerte.
-- Die Tabellen sw_portfolio und sw_userdata der Vorversion bleiben unberührt.

create table public.securities (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  symbol      text not null check (symbol ~ '^[A-Z0-9.^=-]{1,24}$'),
  name        text not null check (length(name) between 1 and 200),
  currency    text not null check (currency ~ '^[A-Z]{3}$'),
  exchange    text not null default '' check (length(exchange) <= 80),
  watched     boolean not null default false,
  sell_target numeric check (sell_target > 0),
  buy_target  numeric check (buy_target > 0),
  note        text not null default '' check (length(note) <= 4000),
  created_at  timestamptz not null default clock_timestamp(),
  updated_at  timestamptz not null default clock_timestamp(),
  unique (user_id, symbol),
  unique (id, user_id)
);

create table public.transactions (
  id          uuid primary key,
  user_id     uuid not null default auth.uid(),
  security_id uuid not null,
  kind        text not null check (kind in ('buy', 'sell', 'dividend', 'split')),
  trade_date  date not null check (trade_date between date '1970-01-01' and current_date + 1),
  trade_time  time,
  quantity    numeric check (quantity > 0 and quantity < 1e12),
  price       numeric check (price > 0 and price < 1e12),
  amount      numeric check (amount > 0 and amount < 1e12),
  ratio       numeric check (ratio > 0 and ratio < 1e6 and ratio <> 1),
  currency    text not null check (currency ~ '^[A-Z]{3}$'),
  fx_rate     numeric not null check (fx_rate > 0),
  fee         numeric not null default 0 check (fee >= 0),
  tax         numeric not null default 0 check (tax >= 0),
  note        text not null default '' check (length(note) <= 1000),
  import_ref  text check (length(import_ref) <= 200),
  created_at  timestamptz not null default clock_timestamp(),
  updated_at  timestamptz not null default clock_timestamp(),
  -- Das Wertpapier muss demselben Konto gehören wie die Buchung.
  foreign key (security_id, user_id) references public.securities (id, user_id) on delete cascade,
  unique (user_id, import_ref),
  check (currency <> 'EUR' or fx_rate = 1),
  check (case kind
    when 'split'    then ratio is not null and quantity is null and price is null and amount is null and fee = 0 and tax = 0
    when 'dividend' then amount is not null and quantity is null and price is null and ratio is null
    else quantity is not null and price is not null and amount is null and ratio is null end)
);
create index transactions_security on public.transactions (security_id, trade_date);
create index transactions_user on public.transactions (user_id, trade_date);

-- Zwischenspeicher des Kursdienstes, nur für den Server lesbar.
create table public.market_cache (
  key        text primary key,
  payload    jsonb not null,
  fetched_at timestamptz not null default now()
);

create function public.touch_row() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  new.user_id := old.user_id;
  new.created_at := old.created_at;
  return new;
end $$;
create trigger touch before update on public.securities for each row execute function public.touch_row();
create trigger touch before update on public.transactions for each row execute function public.touch_row();

-- Sperrt das Wertpapier, damit zwei Geräte nicht gleichzeitig denselben Bestand verkaufen.
create function public.lock_security() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then
    perform 1 from public.securities where id = old.security_id for update;
    if tg_op = 'DELETE' then return old; end if;
    if new.security_id <> old.security_id then
      raise exception 'Eine Buchung kann nicht auf ein anderes Wertpapier verschoben werden.' using errcode = 'P0001';
    end if;
  else
    perform 1 from public.securities where id = new.security_id for update;
  end if;
  return new;
end $$;
create trigger lock_holdings before insert or update or delete on public.transactions
  for each row execute function public.lock_security();

-- Der Bestand darf zu keinem Zeitpunkt negativ werden. Reihenfolge wie in src/core/ledger.ts.
create function public.check_holdings() returns trigger language plpgsql set search_path = '' as $$
declare
  held numeric := 0;
  t record;
begin
  for t in
    select kind, quantity, ratio, trade_date from public.transactions
    where security_id = coalesce(new.security_id, old.security_id)
    order by trade_date, case kind when 'split' then 0 when 'buy' then 1 when 'sell' then 2 else 3 end,
             trade_time nulls first, created_at, id
  loop
    if t.kind = 'buy' then held := held + t.quantity;
    elsif t.kind = 'split' then held := held * t.ratio;
    elsif t.kind = 'sell' then
      if t.quantity > held then
        raise exception 'OVERSOLD' using errcode = 'P0001',
          detail = format('%s|%s|%s', t.trade_date, t.quantity, trim_scale(held));
      end if;
      held := held - t.quantity;
    end if;
  end loop;
  return null;
end $$;
create trigger holdings_never_negative
  after insert or update or delete on public.transactions for each row execute function public.check_holdings();

-- Wertpapier (falls neu) und Buchung in einem Schritt. Wiederholte Aufrufe mit derselben id buchen nicht doppelt.
create function public.record_transaction(p_security jsonb, p_transaction jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare sid uuid;
begin
  insert into public.securities (symbol, name, currency, exchange)
  values (p_security->>'symbol', p_security->>'name', p_security->>'currency', coalesce(p_security->>'exchange', ''))
  on conflict (user_id, symbol) do nothing;
  select id into strict sid from public.securities where user_id = auth.uid() and symbol = p_security->>'symbol';
  insert into public.transactions (id, security_id, kind, trade_date, trade_time, quantity, price, amount, ratio, currency, fx_rate, fee, tax, note)
  select x.id, sid, x.kind, x.trade_date, x.trade_time, x.quantity, x.price, x.amount, x.ratio, x.currency, x.fx_rate,
         coalesce(x.fee, 0), coalesce(x.tax, 0), coalesce(x.note, '')
  from jsonb_populate_record(null::public.transactions, p_transaction) x
  on conflict (id) do nothing;
  return sid;
end $$;

-- Import und Wiederherstellung: ganz oder gar nicht, beliebig oft wiederholbar.
create function public.import_data(p_securities jsonb, p_transactions jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
  started timestamptz := clock_timestamp();
  n_sec int; n_tx int;
begin
  if me is null then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  insert into public.securities (symbol, name, currency, exchange, watched, sell_target, buy_target, note)
  select x.symbol, x.name, x.currency, coalesce(x.exchange, ''), coalesce(x.watched, false), x.sell_target, x.buy_target, coalesce(x.note, '')
  from jsonb_populate_recordset(null::public.securities, p_securities) x
  on conflict (user_id, symbol) do nothing;
  get diagnostics n_sec = row_count;

  insert into public.transactions (id, security_id, kind, trade_date, trade_time, quantity, price, amount, ratio, currency, fx_rate, fee, tax, note, import_ref, created_at)
  select gen_random_uuid(), s.id, x.kind, x.trade_date, x.trade_time, x.quantity, x.price, x.amount, x.ratio, x.currency, x.fx_rate,
         coalesce(x.fee, 0), coalesce(x.tax, 0), coalesce(x.note, ''), x.import_ref, started + r.n * interval '1 microsecond'
  from jsonb_array_elements(p_transactions) with ordinality r(v, n)
  cross join lateral jsonb_populate_record(null::public.transactions, r.v) x
  left join public.securities s on s.user_id = me and s.symbol = r.v->>'symbol'
  where not exists (
    select 1 from public.transactions o
    where o.user_id = me and (o.import_ref = x.import_ref or 'tx:' || o.id::text = x.import_ref))
  on conflict (user_id, import_ref) do nothing;
  get diagnostics n_tx = row_count;
  return jsonb_build_object('securities', n_sec, 'transactions', n_tx, 'skipped', jsonb_array_length(p_transactions) - n_tx);
end $$;

create function public.delete_all_data() returns void language sql security invoker set search_path = '' as $$
  delete from public.securities where user_id = auth.uid();
$$;

-- Zugriffsrechte: jedes Konto sieht und ändert ausschließlich eigene Zeilen.
alter table public.securities enable row level security;
alter table public.transactions enable row level security;
alter table public.market_cache enable row level security;
create policy own_rows on public.securities for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.transactions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.securities, public.transactions, public.market_cache from anon, authenticated;
grant select, insert, update, delete on public.securities, public.transactions to authenticated;
grant select, insert, update, delete on public.market_cache to service_role;
revoke execute on function public.record_transaction(jsonb, jsonb), public.import_data(jsonb, jsonb), public.delete_all_data(),
  public.touch_row(), public.lock_security(), public.check_holdings() from public, anon;
grant execute on function public.record_transaction(jsonb, jsonb), public.import_data(jsonb, jsonb), public.delete_all_data() to authenticated;
