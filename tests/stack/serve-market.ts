// Startet die unveränderte Edge Function; nur Adresse und Port werden für den Test festgelegt.
const serve = Deno.serve
// @ts-ignore Testumgebung
Deno.serve = (handler: Deno.ServeHandler) => serve({ hostname: '127.0.0.1', port: Number(Deno.args[0]) }, handler)
await import('../../supabase/functions/market/index.ts')
