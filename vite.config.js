import { pagePolicy, securityHeaders } from './worker/security.ts'

// A static host has no server to set headers, so ship them with the files.
const server = process.env.VITE_ROOMS
const staticHost = {
  name: 'static-host',
  generateBundle() {
    const headers = { ...securityHeaders, 'content-security-policy': pagePolicy(server) }
    const lines = Object.entries(headers).map(([name, value]) => '  ' + name + ': ' + value)
    this.emitFile({
      type: 'asset',
      fileName: '_headers',
      source:
        ['/*', ...lines, '/assets/*', '  cache-control: public, max-age=31536000, immutable'].join('\n') + '\n',
    })
    // Without this page Cloudflare answers every unknown path with the game.
    this.emitFile({
      type: 'asset',
      fileName: '404.html',
      source: '<!doctype html><title>Tron:3D</title><p>Page not found. <a href="/">Open Tron:3D</a></p>\n',
    })
  },
}
export default {
  server: { host: '127.0.0.1', proxy: { '/play': { target: 'ws://127.0.0.1:3000', ws: true } } },
  plugins: server ? [staticHost] : [],
  build: {
    rollupOptions: {
      output: {
        // Keep the renderer cached between game updates.
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'renderer'
        },
      },
    },
  },
}
