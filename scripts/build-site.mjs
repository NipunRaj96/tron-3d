// Build the existing Vite game and embed the exact output in a single Worker ES module.
import { build } from 'vite'
import { build as bundle } from 'esbuild'
import { cp, mkdir, readFile } from 'node:fs/promises'
import { extname } from 'node:path'
const result = await build({ mode: 'site', build: { write: false } })
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
}
const files = {}
for (const f of result.output) {
  const path = f.fileName === 'index.html' ? '/' : '/' + f.fileName
  const type = types[extname(f.fileName)]
  if (!type) throw Error('Unexpected file ' + path)
  files[path] = [type, Buffer.from(f.type === 'chunk' ? f.code : f.source).toString('base64')]
}
files['/NOTICE.txt'] = ['text/plain; charset=utf-8', (await readFile('public/NOTICE.txt')).toString('base64')]
await mkdir('dist/server', { recursive: true })
await bundle({
  entryPoints: ['worker/index.ts'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  platform: 'browser',
  outfile: 'dist/server/index.js',
  define: { FILES: JSON.stringify(files) },
})
await cp('drizzle', 'dist/drizzle', { recursive: true })
console.log('Built Worker with', Object.keys(files).length, 'game assets')
