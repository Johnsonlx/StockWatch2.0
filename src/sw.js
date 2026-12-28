/* Service Worker von StockWatch. __VERSION__ und __FILES__ setzt der Build ein (vite.config.ts).
   Er speichert nur die Programmdateien. Depotdaten liegen getrennt davon (src/data/offline.ts), Anfragen an Supabase fasst er nicht an. */
const CACHE = 'stockwatch-__VERSION__', FILES = __FILES__
const own = new Set(FILES.map(f => new URL(f, self.registration.scope).href))
// Dateien in assets tragen eine Prüfsumme im Namen und dürfen aus dem Browser-Cache kommen, alles andere frisch vom Server.
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: f.startsWith('./assets/') ? 'default' : 'reload' }))))) })
// Erst auf Wunsch wechseln, damit sich unter einer offenen Eingabe nichts ändert.
self.addEventListener('message', e => { if (e.data === 'neu') self.skipWaiting() })
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('stockwatch-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())) })
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url); u.hash = ''; u.search = ''
  if (r.method !== 'GET') return
  const key = r.mode === 'navigate' && u.href === self.registration.scope ? new URL('index.html', self.registration.scope).href : u.href
  if (own.has(key)) e.respondWith(caches.open(CACHE).then(c => c.match(key)).then(hit => hit ?? fetch(r)))
})
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json() } catch { /* ohne Inhalt */ }
  e.waitUntil(self.registration.showNotification(d.title ?? 'StockWatch', { body: d.body ?? 'Ein Kursalarm wurde ausgelöst.', icon: './icon-192.png', badge: './icon-192.png', tag: d.tag, lang: 'de' }))
})
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = new URL('#/watchlist/alarme', self.registration.scope).href
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async list => { const c = list[0]; if (!c) return self.clients.openWindow(url); await c.focus(); return c.navigate ? c.navigate(url).catch(() => {}) : undefined }))
})
