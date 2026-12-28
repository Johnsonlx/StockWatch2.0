-- StockWatch 5.13: Registrierung nur mit Einladungscode.
-- Legt nur Neues an. Aktien, Buchungen und bestehende Konten bleiben unverändert. Kann gefahrlos mehrfach ausgeführt werden.
-- Wirksam wird die Prüfung erst, wenn sie in Supabase unter Authentication, Hooks als „Before User Created“ eingetragen ist.

-- Codes liegen nur als Prüfwert hier; im Klartext sieht man sie einmal beim Erzeugen.
create table if not exists public.invite_codes (
  hash       text primary key,
  note       text not null default '' check (length(note) <= 100),
  max_uses   int not null check (max_uses between 1 and 1000),
  used       int not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default clock_timestamp()
);
create or replace function public.invite_hash(p_code text) returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex');
$$;
-- Neuer Code, im SQL-Editor aufzurufen: select public.new_invite(5, 30, 'Familie');  -- 5 Konten, 30 Tage gültig
create or replace function public.new_invite(p_uses int default 10, p_days int default 60, p_note text default '') returns text language plpgsql security invoker set search_path = '' as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
begin
  c := substr(c, 1, 4) || '-' || substr(c, 5, 4) || '-' || substr(c, 9, 4);
  insert into public.invite_codes (hash, note, max_uses, expires_at) values (public.invite_hash(c), p_note, p_uses, now() + make_interval(days => p_days));
  return c;
end $$;
-- Ruft Supabase vor jeder Registrierung auf. Ohne gültigen Code entsteht kein Konto. Im Dashboard angelegte Konten sind nicht betroffen.
create or replace function public.check_invite(event jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update public.invite_codes set used = used + 1
  where hash = public.invite_hash(event->'user'->'user_metadata'->>'invite') and used < max_uses and expires_at > now();
  if found then return '{}'::jsonb; end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Der Einladungscode fehlt, stimmt nicht oder ist abgelaufen.'));
end $$;

-- ---------- Zugriffsrechte ----------
alter table public.invite_codes enable row level security; -- ohne Regel: für die App unsichtbar
drop policy if exists mfa_gate on public.invite_codes;
create policy mfa_gate on public.invite_codes as restrictive for all to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
revoke all on public.invite_codes from anon, authenticated;
revoke execute on function public.invite_hash(text), public.new_invite(int, int, text), public.check_invite(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.check_invite(jsonb) to supabase_auth_admin;
