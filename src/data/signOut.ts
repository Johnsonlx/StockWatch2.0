import { current } from '../ui/push'
import { clearOffline } from './offline'
import { client } from './supabase'

/** Abmelden auf diesem Gerät: Push abschalten, gespeicherte Depotdaten löschen, Anmeldung entfernen. */
export async function signOut() {
  try { const s = await current(); if (s) { await client?.from('push_subscriptions').delete().eq('endpoint', s.endpoint); await s.unsubscribe() } } catch { /* ohne Internet: Der Push-Dienst meldet das Gerät beim nächsten Senden als abgemeldet */ }
  await clearOffline()
  for (const k of ['stockwatch.charts', 'stockwatch.depot', 'stockwatch.gelesen']) try { localStorage.removeItem(k) } catch { /* Speicher gesperrt */ }
  await client?.auth.signOut({ scope: 'local' })
}
/** Überall abmelden: Alle Anmeldungen dieses Kontos werden ungültig, Push wird auf allen Geräten abgeschaltet. Wirft, wenn es nicht geklappt hat. */
export async function signOutEverywhere(user: string) {
  const push = await client!.from('push_subscriptions').delete().eq('user_id', user)
  if (push.error && push.error.code !== 'PGRST205' && push.error.code !== '42P01') throw push.error
  const { error } = await client!.auth.signOut({ scope: 'global' }); if (error) throw error
  await signOut()
}
