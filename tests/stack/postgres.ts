/** Startet ein echtes PostgreSQL mit den Supabase-Rollen und spielt die ausgelieferte Migration ein. */
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'

pg.types.setTypeParser(1082, v => v) // date
// Zeitstempel wie PostgREST mit Mikrosekunden ausgeben; ein JS-Datum würde sie abschneiden.
pg.types.setTypeParser(1184, v => v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'))
const ROOT = join(import.meta.dirname, '../..')
const asPostgres = process.getuid?.() === 0
function bin(name: string) {
  const base = '/usr/lib/postgresql'
  const v = existsSync(base) ? readdirSync(base).sort((a, b) => Number(b) - Number(a))[0] : null
  return v ? join(base, v, 'bin', name) : name
}
const run = (cmd: string, args: string[]) => asPostgres
  ? execFileSync('runuser', ['-u', 'postgres', '--', bin(cmd), ...args], { stdio: 'pipe' })
  : execFileSync(bin(cmd), args, { stdio: 'pipe' })

export const SUPABASE_BASE = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role supabase_auth_admin nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, password text, created_at timestamptz not null default now(), last_sign_in_at timestamptz, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade, friendly_name text, status text not null default 'unverified', secret text, created_at timestamptz not null default now());
  grant execute on function auth.jwt() to anon, authenticated, service_role;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;`

/** `only` begrenzt auf die ersten Migrationen, um das Aktualisieren eines älteren Stands zu prüfen */
export async function startPostgres(port: number, only = Infinity) {
  const dir = mkdtempSync(join(tmpdir(), 'sw-pg-'))
  if (asPostgres) { chmodSync(dir, 0o755); execFileSync('chown', ['postgres', dir]) }
  const data = join(dir, 'data')
  // Zeitplaner wie in Supabase, falls auf diesem Rechner vorhanden (Debian/Ubuntu: postgresql-16-cron)
  const cron = existsSync(join(bin('x'), '../../lib/pg_cron.so')) ? ' -c shared_preload_libraries=pg_cron -c cron.database_name=postgres' : ''
  run('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8'])
  run('pg_ctl', ['-D', data, '-w', '-l', join(dir, 'log'), '-o', `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1 -c fsync=off${cron}`, 'start'])
  const pool = new pg.Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres', max: 12 })
  await pool.query(SUPABASE_BASE)
  // Tabellen der Vorversion: Die Migration muss daneben funktionieren.
  await pool.query(`create table public.sw_portfolio (id text primary key, user_id uuid not null references auth.users on delete cascade, symbol text not null, target_price float8 not null, name text default '', currency text default '', purchases jsonb not null default '[]', created_at timestamptz default now());
    alter table public.sw_portfolio enable row level security; create policy own on public.sw_portfolio for all using (auth.uid() = user_id);
    create table public.sw_userdata (user_id uuid primary key references auth.users on delete cascade, trade_log jsonb default '[]', watchlist jsonb default '[]', settings jsonb default '{}', updated_at timestamptz default now());
    alter table public.sw_userdata enable row level security; create policy own on public.sw_userdata for all using (auth.uid() = user_id);
    grant all on public.sw_portfolio, public.sw_userdata to authenticated;`)
  for (const f of readdirSync(join(ROOT, 'supabase/migrations')).sort().slice(0, only)) await pool.query(readFileSync(join(ROOT, 'supabase/migrations', f), 'utf8'))
  return {
    pool,
    async stop() { await pool.end(); run('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']); rmSync(dir, { recursive: true, force: true }) },
  }
}
/** Führt `fn` wie PostgREST aus: eigene Transaktion, Rolle und Token-Inhalt des Nutzers. */
export async function asRole<T>(pool: pg.Pool, role: 'anon' | 'authenticated' | 'service_role', uid: string | null, fn: (c: pg.PoolClient) => Promise<T>, aal = 'aal1', amr: object[] = []): Promise<T> {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${role}`)
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(uid ? { sub: uid, role, aal, amr } : { role })])
    const r = await fn(c)
    await c.query('commit')
    return r
  } catch (e) { await c.query('rollback').catch(() => {}); throw e } finally { c.release() }
}
