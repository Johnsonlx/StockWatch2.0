import { current } from '../ui/push'
import { clearOffline } from './offline'
import { client } from './supabase'

/** Abmelden auf diesem Gerät: Push abschalten, gespeicherte Depotdaten löschen, Anmeldung entfernen. */
export async function signOut() {
  try { const s = await current(); if (s) { await client?.from('push_subscriptions').delete().eq('endpoint', s.endpoint); await s.unsubscribe() } } catch { /* ohne Internet: Der Push-Dienst meldet das Gerät beim nächsten Senden als abgemeldet */ }
  await clearOffline()
  for (const k of ['stockwatch.charts', 'stockwatch.depot']) try { localStorage.removeItem(k) } catch { /* Speicher gesperrt */ }
  await client?.auth.signOut({ scope: 'local' })
}
