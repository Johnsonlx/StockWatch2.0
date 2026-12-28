import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
/** Schreibt sw.js mit der Liste aller Programmdateien. Die Prüfsumme sorgt dafür, dass jeder geänderte Build als neue Version erkannt wird. */
const serviceWorker = (): Plugin => ({
  name: 'stockwatch-sw', apply: 'build', enforce: 'post',
  generateBundle: { order: 'post', handler(_o, bundle) {
    const built = Object.values(bundle), hash = createHash('sha256'), pub = readdirSync('public')
    // Schriften für andere Sprachen lädt der Browser nur bei Bedarf; sie bleiben draußen.
    const files = [...built.map(f => f.fileName).filter(f => !/vietnamese|extra-wght|cyrillic|greek/.test(f)), ...pub]
    for (const f of built) hash.update(f.type === 'chunk' ? f.code : f.source)
    for (const f of pub) hash.update(readFileSync(`public/${f}`))
    const source = readFileSync('src/sw.js', 'utf8').replaceAll('__VERSION__', `${version}-${hash.digest('hex').slice(0, 10)}`).replace('FILES = __FILES__', `FILES = ${JSON.stringify([...new Set(files)].map(f => './' + f))}`)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source })
  } },
})
/** Content-Security-Policy: Der Browser führt nur die eigenen Programmdateien aus und verbindet sich nur mit dem eigenen Supabase-Projekt. */
const policy = (supabase: string): Plugin => ({
  name: 'stockwatch-csp', apply: 'build',
  transformIndexHtml: { order: 'post', handler(html) {
    const own = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`)
    const rules = ["default-src 'none'", `script-src 'self' ${own.join(' ')}`, "style-src 'self'", "font-src 'self' data:", "img-src 'self' data:", `connect-src 'self'${supabase ? ` ${new URL(supabase).origin}` : ''}`, "manifest-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'self'"]
    return html.replace('<meta charset="utf-8">', m => `${m}\n  <meta http-equiv="Content-Security-Policy" content="${rules.join('; ')}">`)
  } },
})
// Relative Pfade: läuft unter jeder Adresse, auch in einem GitHub-Pages-Unterordner.
export default defineConfig(({ mode }) => ({
  base: './',
  define: { __VERSION__: JSON.stringify(version) },
  plugins: [react(), ...(mode === 'demo' ? [viteSingleFile()] : [serviceWorker(), policy(process.env.VITE_SUPABASE_URL ?? loadEnv(mode, process.cwd()).VITE_SUPABASE_URL ?? '')])],
  build: { outDir: mode === 'demo' ? 'dist-demo' : 'dist', chunkSizeWarningLimit: 700 },
}))
