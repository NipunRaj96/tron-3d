// Package the solo game, fonts, shaders and notices as one HTML file.
import { build } from 'vite'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const { output } = await build({
  configFile: false,
  mode: 'portable',
  build: {
    write: false,
    assetsInlineLimit: 1024 * 1024,
    modulePreload: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
const scripts = output.filter((f) => f.type === 'chunk')
const styles = output.filter((f) => f.fileName.endsWith('.css'))
assert.equal(scripts.length, 1)
assert.equal(styles.length, 1)
const js = scripts[0].code.replaceAll(/<\/script/gi, '<\\/script')
const css = styles[0].source
const notices = readFileSync('public/NOTICE.txt', 'utf8').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
const html = output
  .find((f) => f.fileName === 'index.html')
  .source.replace(/<script [^>]*src="[^"]+"[^>]*><\/script>/, () => '<script type="module">' + js + '</script>')
  .replace(/<link [^>]*href="[^"]+\.css"[^>]*>/, () => '<style>' + css + '</style>')
  .replace('</body>', () => '<pre hidden id="third-party-notices">' + notices + '</pre></body>')
  .replace('Free Online Light Cycle Bike Game</title>', 'Offline Edition</title>')
assert.ok(html.includes(js) && html.includes(css) && !html.includes('/assets/'))
const name = 'Tron-3D-v012-offline.html'
writeFileSync(name, html)
console.log(name, Buffer.byteLength(html), 'bytes')
