import { readFileSync, readdirSync } from 'node:fs'
import { pagePolicy, securityHeaders } from './worker/security.ts'

// The static copy is the public site: it ships its own headers, and the page
// details, guide and files in site/ that search engines and shared links use.
const server = process.env.VITE_ROOMS
const staticHost = {
  name: 'static-host',
  transformIndexHtml(html, { path }) {
    if (path !== '/index.html') return html
    return html
      .replace(/<link\s+rel="icon"[^]*?\/>/, () => readFileSync('site/head.html', 'utf8').trim())
      .replace('<!-- guide link -->', '<a id="guideLink" href="/guide"><span data-icon="flag"></span>Guide</a>')
  },
  generateBundle() {
    const headers = { ...securityHeaders, 'content-security-policy': pagePolicy(server) }
    const lines = Object.entries(headers).map(([name, value]) => '  ' + name + ': ' + value)
    this.emitFile({
      type: 'asset',
      fileName: '_headers',
      source:
        ['/*', ...lines, '/assets/*', '  cache-control: public, max-age=31536000, immutable'].join('\n') + '\n',
    })
    // Without 404.html Cloudflare answers every unknown path with the game.
    for (const fileName of readdirSync('site'))
      if (fileName !== 'head.html')
        this.emitFile({ type: 'asset', fileName, source: readFileSync('site/' + fileName) })
  },
}
export default {
  server: { host: '127.0.0.1', proxy: { '/play': { target: 'ws://127.0.0.1:3000', ws: true } } },
  plugins: server ? [staticHost] : [],
  build: {
    rollupOptions: {
      input: server ? ['index.html', 'guide.html'] : 'index.html',
      output: {
        // Keep the renderer cached between game updates.
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'renderer'
        },
      },
    },
  },
}
