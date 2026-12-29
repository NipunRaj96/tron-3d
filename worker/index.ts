import { play, type Database } from './rooms.ts'
import { MAX_BYTES, sameOrigin, securityHeaders } from './security.ts'
declare const FILES: Record<string, [string, string]>
const privateHeaders = { ...securityHeaders, 'cache-control': 'no-store' }
const plain = (status: number) => new Response(null, { status, headers: privateHeaders })
function packet(data: object, status = 200) {
  return Response.json(data, { status, headers: privateHeaders })
}
// A chunked request can omit Content-Length. Count bytes before decoding or
// parsing so even a split UTF-8 sequence is handled within the same limit.
async function readMessage(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) return plain(400)
  const bytes = new Uint8Array(MAX_BYTES)
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (length + value.byteLength > MAX_BYTES) {
        void reader.cancel().catch(() => {})
        return plain(413)
      }
      bytes.set(value, length)
      length += value.byteLength
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)))
  } catch {
    return plain(400)
  } finally {
    reader.releaseLock()
  }
}
export default {
  async fetch(request: Request, env: { DB: Database }) {
    const url = new URL(request.url)
    if (url.pathname === '/play') {
      if (request.method !== 'POST') return plain(405)
      if (!sameOrigin(url.origin, request.headers.get('origin'), request.headers.get('sec-fetch-site')))
        return plain(403)
      if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
        return plain(415)
      if (Number(request.headers.get('content-length')) > MAX_BYTES) return plain(413)
      const message = await readMessage(request)
      if (message instanceof Response) return message
      try {
        return packet(await play(env.DB, message))
      } catch {
        console.error('Room update failed')
        return packet({ type: 'error', message: 'Room service is busy. Please retry.' }, 503)
      }
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405)
    if (!Object.hasOwn(FILES, url.pathname)) return plain(404)
    const [type, encoded] = FILES[url.pathname]
    const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(encoded), (s) => s.charCodeAt(0))
    return new Response(bytes, {
      headers: {
        ...securityHeaders,
        'content-type': type,
        'cache-control': url.pathname.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      },
    })
  },
}
