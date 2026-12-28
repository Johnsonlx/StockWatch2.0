import { describe, expect, it } from 'vitest'
import { alertPush, encryptPush, fromB64u, newPushKeys, pushAuthorization, pushHostOk, toB64u, type OpenAlert } from '../../supabase/functions/market/providers'

describe('Push-Verschlüsselung', () => {
  it('Beispiel aus RFC 8291, Anhang A, Zeichen für Zeichen', async () => {
    const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', raw = fromB64u(pub), jwk = { kty: 'EC', crv: 'P-256', x: toB64u(raw.slice(1, 33)), y: toB64u(raw.slice(33)), ext: true }
    const alg = { name: 'ECDH', namedCurve: 'P-256' }, keys = { publicKey: await crypto.subtle.importKey('jwk', jwk, alg, true, []), privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, alg, true, ['deriveBits']) }
    const out = await encryptPush('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', { salt: fromB64u('DGv6ra1nlYgDCS1FRnbzlw'), keys })
    expect(toB64u(out)).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  })
  it('Ausweis: richtig unterschrieben, für den richtigen Dienst, höchstens 24 Stunden', async () => {
    const k = await newPushKeys(), now = Date.UTC(2026, 11, 28), h = await pushAuthorization('https://web.push.apple.com/abc', 'https://x.supabase.co', k, now), [, t, pub] = /^vapid t=(.+), k=(.+)$/.exec(h)!, [a, b, s] = t!.split('.')
    expect(pub).toBe(k.public_key); expect(JSON.parse(atob(b!.replace(/-/g, '+').replace(/_/g, '/')))).toEqual({ aud: 'https://web.push.apple.com', exp: now / 1000 + 43200, sub: 'https://x.supabase.co' })
    const key = await crypto.subtle.importKey('raw', fromB64u(pub!), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64u(s!), new TextEncoder().encode(`${a}.${b}`))).toBe(true)
  })
  it('nur bekannte Push-Dienste', () => {
    for (const u of ['https://web.push.apple.com/x', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://db5p.notify.windows.com/w/?token=x']) expect(pushHostOk(u), u).toBe(true)
    for (const u of ['http://web.push.apple.com/x', 'https://evil.de/push.apple.com', 'https://push.apple.com.evil.de/', 'https://xpush.apple.com/', 'https://web.push.apple.com:8443/', 'http://169.254.169.254/', 'quatsch']) expect(pushHostOk(u), u).toBe(false)
  })
  it('Text nennt Kurs und Grenze', () => {
    const p = alertPush({ id: '1', kind: 'above', waiting: false, triggered_at: null, triggered_price: null, quote_at: null, mail_state: null, symbol: 'SAP.DE', name: 'SAP', currency: 'EUR', email: null, price_limit: 200 } as OpenAlert, 201.5)
    expect(p).toEqual({ title: 'SAP: Kurs auf oder über deiner Grenze', body: 'Kurs 201,50 €, deine Grenze 200,00 €. Der Kurs kann verzögert sein.' })
  })
})
