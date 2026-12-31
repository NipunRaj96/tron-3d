import { matchMap, type MapId } from './src/maps.ts'
import { fieldSize, gpLocked } from './src/gp.ts'
import { assignName, lineup } from './src/riders.ts'
import type { Format } from './src/objectives.ts'
import { createServer } from 'node:http'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve, extname } from 'node:path'
import { gzipSync } from 'node:zlib'
import { randomBytes } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'
import { validTeams } from './src/sumo.ts'
import { Game } from './src/sim.ts'
import { snapshot } from './src/network.ts'
import { pagePolicy, sameOrigin, securityHeaders, validMessage } from './worker/security.ts'

// Configure the external origin for a TLS reverse proxy. Forwarded headers
// are not trusted because this process can also serve HTTP directly.
// Render provides its own address, so a plain deploy needs no setup there.
const external = process.env.PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL
const publicOrigin = external && new URL(external).origin
if (publicOrigin && !/^https?:\/\//.test(publicOrigin)) throw Error('Expected an HTTP(S) PUBLIC_ORIGIN')
// The site can also be served from a static host. Only that exact address may
// open rooms from elsewhere.
const siteOrigin = process.env.SITE_ORIGIN && new URL(process.env.SITE_ORIGIN).origin
if (siteOrigin && !/^https?:\/\//.test(siteOrigin)) throw Error('Expected an HTTP(S) SITE_ORIGIN')
function originFor(host?: string) {
  return publicOrigin || (host && /^[A-Za-z0-9.\[\]:-]+$/.test(host) ? 'http://' + host : '')
}
const dir = resolve('dist')
const cache = new Map<string, { data: Buffer; zipped: Buffer }>()
const types: Record<string, string> = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
  '.ico': 'image/x-icon',
}
const server = createServer((req, res) => {
  const origin = originFor(req.headers.host)
  for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value)
  res.setHeader('Content-Security-Policy', pagePolicy(origin))
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' })
    res.end()
    return
  }
  const [url, query] = (req.url || '').split('?')
  // One address for players. Old links and invites carry on to the static site.
  if (siteOrigin && (url === '/' || url === '/index.html')) {
    res.writeHead(302, { Location: siteOrigin + '/' + (query ? '?' + query : ''), 'Cache-Control': 'no-cache' })
    res.end()
    return
  }
  const path = join(dir, url === '/' ? 'index.html' : url)
  const type = types[extname(path)]
  // The managed build can share dist/ with private deployment artifacts.
  if (!type || !/^\/(?:index\.html|NOTICE\.txt|assets\/[A-Za-z0-9_-]+[.\w-]*)?$/.test(url)) {
    res.writeHead(404)
    res.end()
    return
  }
  if (!cache.has(path)) {
    try {
      if (realpathSync(path) !== path || !statSync(path).isFile()) throw Error('Not a public file')
      const data = readFileSync(path)
      cache.set(path, { data, zipped: gzipSync(data) })
    } catch {
      res.writeHead(404)
      res.end()
      return
    }
  }
  const file = cache.get(path)!
  const gz = req.headers['accept-encoding']?.includes('gzip')
  res.setHeader('Content-Type', type)
  res.setHeader(
    'Cache-Control',
    url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  )
  res.setHeader('Vary', 'Accept-Encoding')
  if (gz) res.setHeader('Content-Encoding', 'gzip')
  res.end(req.method === 'HEAD' ? undefined : gz ? file.zipped : file.data)
})
server.maxConnections = 512
const wss = new WebSocketServer({ noServer: true, path: '/play', maxPayload: 1024, maxFragments: 64 })
server.on('upgrade', (req, socket, head) => {
  // A refused client can reset before the reply is written. Without a listener
  // that error is uncaught and takes every match down with it.
  socket.on('error', () => socket.destroy())
  const expected = originFor(req.headers.host)
  const site = req.headers['sec-fetch-site']
  const fromSite = !!siteOrigin && req.headers.origin === siteOrigin
  if (!expected || Array.isArray(site) || !(fromSite || sameOrigin(expected, req.headers.origin, site))) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    return
  }
  if (wss.clients.size >= 256) {
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n')
    return
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
})
type Member = {
  name?: string
  id: number
  ws: WebSocket
  ready: boolean
  keys: number
  ticket: string
  until: number
  boost: boolean
}
type Room = {
  names?: string[]
  format?: Format
  mapId?: MapId
  teams: number
  threeLives: boolean
  fill: boolean
  code: string
  queue: boolean
  count: number
  players: Member[]
  game?: Game
  from: number
  touched: number
}
// Sending an invite can suspend a phone's browser. Hold private lobby seats
// through the app switch, and close rooms nobody has touched for ten minutes.
const LOBBY_MS = 90000,
  SEAT_MS = 20000,
  IDLE_MS = 600000
const rooms = new Map<string, Room>()
function send(ws: WebSocket, msg: object) {
  if (ws.readyState !== WebSocket.OPEN) return
  if (ws.bufferedAmount > 65536) ws.close()
  else ws.send(JSON.stringify(msg))
}
function startFrame(r: Room, p: Member) {
  p.ticket = randomBytes(24).toString('hex')
  p.keys = 0
  p.boost = false
  p.ready = false
  send(p.ws, {
    type: 'start',
    id: p.id,
    count: fieldSize(r.count, r.format),
    threeLives: r.threeLives,
    mapId: r.mapId,
    format: r.format,
    teams: r.teams,
    code: r.code,
    ticket: p.ticket,
    dome: r.game?.sumo,
    names: r.names,
  })
}
// The longest-seated rider who is still connected runs the lobby.
const hostOf = (r: Room) => r.players.find((p) => !p.until) ?? r.players[0]
function roster(r: Room) {
  r.touched = Date.now()
  const players = r.players.map(({ id, ready, name, until }) => ({ id, ready, name, away: !!until }))
  for (const p of r.players) {
    if (!r.queue) p.ticket ||= randomBytes(24).toString('hex')
    send(p.ws, {
      type: 'lobby',
      code: r.code,
      count: r.count,
      threeLives: r.threeLives,
      mapId: r.mapId,
      format: r.format,
      teams: r.teams,
      queue: r.queue,
      players,
      id: p.id,
      host: hostOf(r).id,
      fill: r.fill,
      ticket: r.queue ? undefined : p.ticket,
    })
  }
}
function lobby(r: Room) {
  roster(r)
  const { players } = r
  if ((players.length === r.count || r.fill) && players.every((p) => p.ready)) {
    const g = (r.game = new Game(
      fieldSize(r.count, r.format),
      false,
      r.threeLives,
      r.teams,
      undefined,
      r.format,
      r.mapId,
    ))
    for (const b of g.bikes) b.bot = !players.some((p) => p.id === b.id)
    r.from = 0
    r.names = lineup(fieldSize(r.count, r.format), r.players)
    for (const p of r.players) startFrame(r, p)
  }
}
function remove(r: Room, p: Member) {
  r.players = r.players.filter((o) => o !== p)
  if (!r.players.length) rooms.delete(r.code)
  else if (!r.game) lobby(r)
  else if (r.game.status === 'over') roster(r)
}
// Back from the results to an open lobby.
function reopen(r: Room) {
  if (r.queue) r.players = r.players.filter((p) => !p.until)
  for (const p of r.players) p.ticket = p.until ? p.ticket : ''
  r.names = undefined
  r.game = undefined
}
// A seat belongs to the same rider for 20 seconds after a transport failure,
// or 90 in a private lobby. AI drives a live match in the meantime. Voluntary exits immediately release the reservation.
function leave(r: Room, p: Member, voluntary: boolean) {
  if (r.game) {
    if (r.game.status !== 'over') r.game.bikes[p.id].bot = true
    if (!voluntary) {
      p.until = Date.now() + SEAT_MS
      return
    }
  } else if (!r.game && !r.queue && !voluntary) {
    p.until = Date.now() + LOBBY_MS
    p.ready = false
    lobby(r)
    return
  }
  remove(r, p)
}
const pending = new Set<WebSocket>()
wss.on('connection', (ws) => {
  let room: Room | undefined
  const admission = setTimeout(() => {
    if (!room) ws.close()
  }, 15000).unref()
  let me: Member = { id: 0, ws, ready: false, keys: 0, ticket: '', until: 0, boost: false }
  ws.on('error', () => ws.terminate())
  ws.on('pong', () => pending.delete(ws))
  let windowStart = Date.now(),
    events = 0
  ws.on('message', (data, binary) => {
    if (Date.now() - windowStart >= 1000) {
      windowStart = Date.now()
      events = 0
    }
    if (binary || ++events > 100) {
      ws.close()
      return
    }
    let m
    try {
      m = JSON.parse(data.toString())
    } catch {
      return
    }
    if (ws.readyState !== WebSocket.OPEN) return
    if (!validMessage(m, false)) {
      send(ws, { type: 'error', message: 'Invalid request.' })
      return
    }
    if (room) {
      if (me.ws !== ws) return
      if (m.type === 'leave') {
        leave(room, me, true)
        room = undefined
        ws.close()
        return
      }
      if (m.type === 'ping' && Number.isFinite(m.sent)) {
        send(ws, { type: 'pong', sent: m.sent })
        return
      }
      room.touched = Date.now()
      if (m.type === 'key' && Number.isInteger(m.keys)) {
        me.keys = m.keys & 63
        if (me.keys & 16) me.boost = true
        return
      }
      if (room.game && room.game.status !== 'over') return
      if (m.type === 'ready') {
        me.ready = !me.ready
        if (room.game) reopen(room)
        lobby(room)
      }
      if (m.type === 'name' && !room.queue && !room.game) {
        const name = assignName(
          m.name,
          room.players.filter((p) => p !== me),
        )
        if (name !== me.name) {
          me.name = name
          me.ready = false
          lobby(room)
        }
      }
      if (m.type === 'fill' && !room.queue && !room.game && hostOf(room) === me) {
        // Everyone here is already waiting. Adding bots starts the match.
        const go = !room.fill && room.players.every((p) => p.ready)
        room.fill = !room.fill
        if (!go) for (const p of room.players) p.ready = false
        lobby(room)
      }
      if (m.type === 'side' && !room.queue && !room.game) {
        const teams = room.teams || 2
        const target = Number.isInteger(m.team) && m.team >= 0 && m.team < teams ? m.team : (me.id + 1) % teams
        const slot = Array.from({ length: room.count }, (_, i) => i).find(
          (i) => i % teams === target && !room!.players.some((p) => p.id === i),
        )
        if (slot !== undefined) {
          me.id = slot
          me.ready = false
          lobby(room)
        }
      }
      return
    }
    if (m.type === 'resume') {
      const r = rooms.get(m.code)
      const seat = r?.players.find((p) => p.ticket && p.ticket === m.ticket)
      if (!r || !seat || (seat.until && seat.until < Date.now())) {
        send(ws, { type: 'error', message: 'Your match seat is no longer reserved.' })
        return
      }
      const previous = seat.ws
      room = r
      me = seat
      me.ws = ws
      me.until = 0
      previous.close()
      if (!r.game) {
        // A fresh ticket stops the replaced tab from taking the seat back.
        me.ticket = ''
        lobby(r)
        return
      }
      r.game.bikes[me.id].bot = false
      startFrame(r, me)
      send(ws, snapshot(r.game, 0))
      return
    }
    if (m.type === 'join') {
      const r = rooms.get(m.code)
      // Friends can come back while someone is still reading the results.
      if (r && !r.queue && r.game?.status === 'over' && r.players.length < r.count) reopen(r)
      if (!r || r.queue || r.game || r.players.length >= r.count) {
        send(ws, { type: 'error', message: 'Room unavailable or full.' })
        return
      }
      if (gpLocked(r.mapId, m.gp)) {
        send(ws, { type: 'error', message: gpLocked(r.mapId, m.gp) })
        return
      }
      room = r
    } else if (m.type === 'queue' || m.type === 'create') {
      const teams = m.teams ?? 0
      const format = m.format
      const mapId = matchMap(m.mapId, format, teams)
      if (!mapId) {
        send(ws, { type: 'error', message: 'Invalid map.' })
        return
      }
      if (
        format !== undefined &&
        ((format !== 'race' &&
          format !== 'ctf' &&
          format !== 'death' &&
          format !== 'blade' &&
          format !== 'gp' &&
          format !== 'parkour') ||
          teams !== 0 ||
          m.threeLives === true)
      ) {
        send(ws, { type: 'error', message: 'Invalid game format.' })
        return
      }
      if (gpLocked(mapId, m.gp)) {
        send(ws, { type: 'error', message: gpLocked(mapId, m.gp) })
        return
      }
      if (teams !== 0 ? !validTeams(m.count, teams) : ![2, 4, 8].includes(m.count)) {
        send(ws, { type: 'error', message: 'Choose valid teams with up to eight riders.' })
        return
      }
      const queue = m.type === 'queue',
        threeLives = !teams && m.threeLives === true
      if (queue)
        room = Array.from(rooms.values()).find(
          (r) =>
            r.queue &&
            r.teams === teams &&
            r.format === format &&
            r.mapId === mapId &&
            r.threeLives === threeLives &&
            r.count === m.count &&
            !r.game &&
            r.players.length < r.count &&
            // Someone still reading the last result is not looking for a match.
            r.players.every((p) => p.ready),
        )
      if (!room) {
        if (rooms.size >= 64) {
          send(ws, { type: 'error', message: 'Room service is busy. Please retry.' })
          return
        }
        let code
        do {
          code = randomBytes(4).toString('hex').toUpperCase()
        } while (rooms.has(code))
        room = {
          code,
          teams,
          format,
          mapId,
          threeLives,
          count: m.count,
          queue,
          fill: false,
          players: [],
          from: 0,
          touched: Date.now(),
        }
        rooms.set(code, room)
      }
    }
    if (!room) return
    while (room.players.some((p) => p.id === me.id)) me.id++
    me.name = assignName(m.name, room.players)
    me.ready = room.queue
    room.players.push(me)
    lobby(room)
  })
  ws.on('close', () => {
    clearTimeout(admission)
    pending.delete(ws)
    if (room && me.ws === ws) leave(room, me, false)
  })
})
setInterval(() => {
  for (const ws of wss.clients) {
    if (pending.has(ws)) ws.terminate()
    else if (ws.readyState === 1) {
      pending.add(ws)
      ws.ping()
    }
  }
}, 6000).unref()
setInterval(() => {
  const now = Date.now()
  for (const r of rooms.values()) {
    for (const p of r.players) if (p.until && p.until <= now) remove(r, p)
    if ((!r.game || r.game.status === 'over') && now - r.touched > IDLE_MS) {
      rooms.delete(r.code)
      for (const p of r.players) {
        send(p.ws, { type: 'error', message: 'This room closed after ten minutes without activity.' })
        p.ws.close()
      }
    }
  }
}, 500).unref()
let last = performance.now(),
  acc = 0
setInterval(() => {
  const now = performance.now()
  acc += Math.min(150, now - last)
  last = now
  while (acc >= 1000 / 60) {
    acc -= 1000 / 60
    for (const r of rooms.values()) {
      const g = r.game
      if (!g || g.status === 'over') continue
      for (const p of r.players)
        if (!p.until) {
          g.bikes[p.id].keys = p.keys | (p.boost ? 16 : 0)
          p.boost = false
        }
      g.step()
      if (g.tick < r.from) r.from = 0
      if ((g.status === 'race' ? g.tick : g.timer) % 3 === 0 || String(g.status) === 'over') {
        const payload = JSON.stringify(snapshot(g, r.from))
        for (const p of r.players)
          if (p.ws.readyState === 1) {
            if (p.ws.bufferedAmount > 65536) p.ws.close()
            else p.ws.send(payload)
          }
        r.from = g.tick
      }
    }
  }
}, 8)
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () =>
  console.log('Tron:3D live on', server.address()),
)
