// Local runner for the managed preview. Match state is held in in-memory SQLite.
import { createServer } from 'node:http'
import worker from '../dist/server/index.js'
import { MAX_BYTES } from '../worker/security.ts'
import { database } from './local-db.mjs'
const env = { DB: database() }
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined)
createServer(async (req, res) => {
  try {
    const chunks = []
    let length = 0
    for await (const part of req.iterator({ destroyOnReturn: false })) {
      length += part.length
      if (length > MAX_BYTES || req.method === 'GET' || req.method === 'HEAD') {
        res.writeHead(length > MAX_BYTES ? 413 : 400, { Connection: 'close' })
        res.end()
        return
      }
      chunks.push(part)
    }
    const request = new Request('http://' + req.headers.host + req.url, {
      method: req.method,
      headers: req.headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    })
    const r = await worker.fetch(request, env)
    res.writeHead(r.status, Object.fromEntries(r.headers))
    res.end(Buffer.from(await r.arrayBuffer()))
  } catch {
    res.writeHead(500)
    res.end()
  }
}).listen(Number(arg('--port') || process.env.PORT || 5173), arg('--host') || '127.0.0.1')
