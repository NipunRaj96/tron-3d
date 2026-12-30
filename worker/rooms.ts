import { matchMap, type MapId } from '../src/maps.ts'
import { fieldSize, gpLocked } from '../src/gp.ts'
import { assignName, lineup } from '../src/riders.ts'
import { Vector3 } from 'three'
import { Game, Bike } from '../src/sim.ts'
import { validTeams } from '../src/sumo.ts'
import { snapshot } from '../src/network.ts'
import { validMessage } from './security.ts'
import type { Format } from '../src/objectives.ts'

interface Statement {
  bind(...args: (string | number | null)[]): Statement
  first<T>(): Promise<T | null>
  run(): Promise<{ meta: { changes: number } }>
}
export interface Database {
  prepare(sql: string): Statement
}
type Pilot = { id: number; name?: string; token: string; ready: boolean; last?: string; boost?: number }
type Controls = { keys: number; seen: number; boost: number }
type Room = {
  count: number
  teams: number
  format?: Format
  mapId?: MapId
  threeLives: boolean
  queue: boolean
  fill: boolean
  players: Pilot[]
  match: number
  names?: string[]
  stepAt: number
  over: boolean
}
type Row = {
  code: string
  revision: number
  touched: number
  room: string
  controls: string
  race: string | null
}
type Message = {
  type: string
  name?: string
  code?: string
  ticket?: string
  count?: number
  teams?: number
  threeLives?: boolean
  format?: Format
  mapId?: MapId
  team?: number
  action?: string
  from?: number
  elapsed?: number
  match?: number
  keys?: number
  boost?: number
  gp?: number
}
const fail = (message: string) => ({ type: 'error', message })
const gone = () => fail('Room unavailable or full. Ask the host for a fresh invite.')
const expired = () => fail('Your seat has expired. Join a new room to ride again.')
const secret = () => crypto.randomUUID().replaceAll('-', '')
const TTL = 120000
// Sending an invite can suspend a mobile browser's timers. Keep the private
// lobby alive through the app switch without extending live or queue seats.
const PRIVATE_LOBBY_MS = 90000
const SEAT_MS = 20000
function rules(m: Message): Room | undefined {
  const count = m.count ?? 0,
    teams = m.teams ?? 0,
    format = m.format,
    threeLives = m.threeLives === true
  if (teams !== 0 ? !validTeams(count, teams) : ![2, 4, 8].includes(count)) return
  if (
    format !== undefined &&
    ((format !== 'race' &&
      format !== 'ctf' &&
      format !== 'death' &&
      format !== 'blade' &&
      format !== 'gp' &&
      format !== 'parkour') ||
      teams !== 0 ||
      threeLives)
  )
    return
  const mapId = matchMap(m.mapId, format, teams)
  if (!mapId) return
  return {
    count,
    mapId,
    teams,
    format,
    threeLives: !teams && threeLives,
    queue: m.type === 'queue',
    fill: false,
    players: [],
    match: 0,
    stepAt: 0,
    over: false,
  }
}
function queueKey(r: Room) {
  return r.queue && !r.stepAt && r.players.length < r.count && r.players.every((p) => p.ready)
    ? [
        r.count,
        r.teams,
        r.mapId ?? matchMap(undefined, r.format, r.teams),
        r.format ?? (r.threeLives ? 'lives' : 'classic'),
      ].join('/')
    : null
}

// Checkpoints include hidden simulation fields such as collision locks and AI state.
// The public snapshot sent to a player contains only render and gameplay data.
export function saveGame(game: Game) {
  return JSON.stringify({
    ...game,
    bikes: game.bikes.map((b) => ({
      ...b,
      trail: b.trail.map((q) => [q.t, q.p.x, q.p.y, q.p.z, q.n.x, q.n.y, q.n.z]),
    })),
  })
}
export function loadGame(s: string): Game {
  const value = JSON.parse(s)
  const g = Object.assign(Object.create(Game.prototype), value) as Game
  g.mapId ??= matchMap(undefined, g.objective?.kind, g.sumo?.teams)!
  g.bikes = g.bikes.map((b) => {
    Object.setPrototypeOf(b, Bike.prototype)
    b.push ??= new Vector3()
    for (const key of ['d', 'p', 'n', 'old', 'v', 'push'] as const)
      Object.setPrototypeOf(b[key], Vector3.prototype)
    b.pushedAt ??= -Infinity
    b.slip ??= 0
    b.trail = (b.trail as unknown as number[][]).map((p) => ({
      t: p[0],
      p: new Vector3(p[1], p[2], p[3]),
      n: new Vector3(p[4], p[5], p[6]),
    }))
    return b
  })
  return g
}
// A phone suspended by the share sheet stops polling. Friends see it as away,
// and the longest-seated rider who is still here runs the lobby.
const AWAY_MS = 6000
const away = (input: Controls | undefined, now: number) => !input || now - input.seen > AWAY_MS
const hostOf = (r: Room, inputs: Record<string, Controls>, now: number) =>
  r.players.find((p) => !away(inputs[p.token], now)) ?? r.players[0]
function answer(
  code: string,
  r: Room,
  p: Pilot,
  g: Game | undefined,
  m: Message,
  inputs: Record<string, Controls>,
  now: number,
) {
  const { count, teams, threeLives, format, fill, queue, match } = r
  const base = {
    code,
    id: p.id,
    count,
    teams,
    threeLives,
    format,
    mapId: r.mapId ?? matchMap(undefined, format, teams),
  }
  if (!g)
    return {
      ticket: p.token,
      type: 'lobby',
      ...base,
      fill,
      queue,
      host: hostOf(r, inputs, now).id,
      players: r.players.map(({ id, ready, name, token }) => ({
        id,
        ready,
        name,
        away: away(inputs[token], now),
      })),
    }
  // A new round resets tick while total elapsed continues to advance.
  const from =
    m.match === match &&
    Number.isInteger(m.from) &&
    m.from! > 0 &&
    m.from! <= g.tick &&
    Number.isInteger(m.elapsed) &&
    g.elapsed - g.tick === m.elapsed! - m.from!
      ? m.from!
      : 0
  return {
    type: 'match',
    match,
    ...base,
    count: fieldSize(count, format),
    ticket: p.token,
    names: m.match !== match || m.type === 'resume' ? r.names : undefined,
    frame: snapshot(g, from),
  }
}
function step(r: Room, g: Game, inputs: Record<string, Controls>, now: number) {
  // One state transition per committed tick. Never use a client clock to award a point.
  const n = Math.min(30, Math.floor((now - r.stepAt) * 0.06))
  if (n < 2) return false
  const seats = new Map(r.players.map((p) => [p.id, p]))
  for (const b of g.bikes) {
    const p = seats.get(b.id),
      input = p && inputs[p.token]
    b.bot = !p || !input || now - input.seen > 3000
    if (p && input && !b.bot) {
      b.keys = input.keys
      if (input.boost !== p.boost && input.boost > 0) b.keys |= 16
      p.boost = input.boost
    }
  }
  for (let i = 0; i < n; i++) {
    g.step()
    if (!i) for (const p of r.players) if (!g.bikes[p.id].bot) g.bikes[p.id].keys = inputs[p.token].keys
    if (g.status === 'over') {
      r.over = true
      break
    }
  }
  r.stepAt = Math.max(now - 500, r.stepAt + (n * 1000) / 60)
  return true
}
export async function play(db: Database, m: Message, now = Date.now()): Promise<any> {
  if (!validMessage(m, true)) return fail('Invalid request.')
  const create = m.type === 'create' || m.type === 'queue',
    enter = create || m.type === 'join'
  const initial = create ? rules(m) : undefined
  if (create && !initial) return fail('Choose valid teams with up to eight riders.')
  if (initial && gpLocked(initial.mapId, m.gp)) return fail(gpLocked(initial.mapId, m.gp))
  if (!create && (typeof m.code !== 'string' || !/^[A-F0-9]{8}$/.test(m.code))) return gone()
  if (!enter && (typeof m.ticket !== 'string' || !/^([a-f0-9]{32})$/.test(m.ticket))) return expired()
  const token = enter ? secret() : m.ticket!
  const q = initial && queueKey(initial)
  if (create) {
    await db
      .prepare('DELETE FROM rides WHERE code IN (SELECT code FROM rides WHERE touched<? LIMIT 32)')
      .bind(now - TTL)
      .run()
  }
  // Controls are independent of the versioned checkpoint. A rider can submit
  // steering even while another request is committing a new simulation frame.
  if (m.type === 'resume' || (m.type === 'poll' && m.keys !== undefined)) {
    const path = '$."' + token + '"'
    const input = JSON.stringify({
      keys: (m.keys ?? 0) & 63,
      boost: m.type === 'resume' ? 0 : m.boost!,
      seen: now,
    })
    const result = await db
      .prepare(
        `UPDATE rides SET controls=json_set(controls,?,json(?))
      WHERE code=? AND json_extract(controls,?) >= CASE
        WHEN race IS NULL AND json_extract(room, '$.queue')=0 THEN ? ELSE ? END`,
      )
      .bind(path, input, m.code!, path + '.seen', now - PRIVATE_LOBBY_MS, now - SEAT_MS)
      .run()
    if (!result.meta.changes) return expired()
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    let row: Row | null = null
    if (q)
      row = await db
        .prepare('SELECT * FROM rides WHERE queue_key=? AND touched>? ORDER BY touched LIMIT 1')
        .bind(q, now - SEAT_MS)
        .first<Row>()
    else if (!create) row = await db.prepare('SELECT * FROM rides WHERE code=?').bind(m.code!).first<Row>()
    if (!row) {
      if (!initial) return gone()
      const code = secret().slice(0, 8).toUpperCase()
      const p = { id: 0, token, ready: initial.queue, name: assignName(m.name, []) }
      const r = { ...initial, players: [p] }
      // Two requests may both have seen an empty queue. Only the first
      // may open a room. The others retry and occupy its remaining seats.
      const result = await db
        .prepare(
          `INSERT OR IGNORE INTO rides(code,queue_key,revision,touched,room,controls)
           SELECT ?,?,1,?,?,? WHERE NOT EXISTS
           (SELECT 1 FROM rides WHERE queue_key=? AND touched>?)`,
        )
        .bind(
          code,
          queueKey(r),
          now,
          JSON.stringify(r),
          JSON.stringify({ [token]: { keys: 0, boost: 0, seen: now } }),
          q ?? null,
          now - SEAT_MS,
        )
        .run()
      if (!result.meta.changes) continue
      return answer(code, r, p, undefined, m, { [token]: { keys: 0, boost: 0, seen: now } }, now)
    }
    const { code, revision } = row
    if (row.touched < now - TTL) return gone()
    const r: Room = JSON.parse(row.room)
    const inputs: Record<string, Controls> = JSON.parse(row.controls)
    const control = inputs[token]
    const seatLifetime = !r.queue && !row.race ? PRIVATE_LOBBY_MS : SEAT_MS
    if (!enter && (!control || now - control.seen > seatLifetime)) return expired()
    const old = r.players.length
    r.players = r.players.filter((p) => now - inputs[p.token].seen <= seatLifetime)
    let changed = r.players.length !== old
    // A friend joining while the host is away should not start the race
    // against a substitute before the host returns from sharing.
    if (!r.queue && !row.race) {
      for (const pilot of r.players) {
        if (pilot.ready && now - inputs[pilot.token].seen > SEAT_MS) {
          pilot.ready = false
          changed = true
        }
      }
    }
    // Friends can come back while someone is still reading the results.
    if (enter && r.over && !r.queue && r.players.length < r.count) {
      r.stepAt = 0
      r.over = false
      delete r.names
      row.race = null
    }
    let p = r.players.find((p) => p.token === token)
    if (enter) {
      if (r.stepAt || r.queue !== (m.type === 'queue') || r.players.length >= r.count || !r.players.length)
        return gone()
      if (gpLocked(r.mapId, m.gp)) return fail(gpLocked(r.mapId, m.gp))
      let id = 0
      while (r.players.some((p) => p.id === id)) id++
      p = { id, token, ready: r.queue, name: assignName(m.name, r.players) }
      r.players.push(p)
      inputs[token] = { keys: 0, boost: 0, seen: now }
      changed = true
    }
    if (!p) return expired()
    let g = row.race ? loadGame(row.race) : undefined
    const action = typeof m.action === 'string' && m.action.length <= 48 && m.action !== p.last
    if (m.type === 'leave') {
      r.players = r.players.filter((member) => member !== p)
      if (!r.players.length) {
        const del = await db.prepare('DELETE FROM rides WHERE code=? AND revision=?').bind(code, revision).run()
        if (del.meta.changes) return { type: 'left' }
        continue
      }
      changed = true
    } else if (action && (!g || r.over)) {
      if (m.type === 'ready') {
        if (r.over) {
          r.stepAt = 0
          r.over = false
          // A completed match can include riders who have left the lobby.
          delete r.names
          g = undefined
        }
        p.ready = !p.ready
        changed = true
      } else if (m.type === 'name' && !g && !r.queue) {
        const name = assignName(
          m.name,
          r.players.filter((v) => v !== p),
        )
        if (name !== p.name) {
          p.name = name
          p.ready = false
          changed = true
        }
      } else if (m.type === 'fill' && !r.queue && !g && hostOf(r, inputs, now) === p) {
        const go = !r.fill && r.players.every((pilot) => pilot.ready)
        r.fill = !r.fill
        if (!go) for (const pilot of r.players) pilot.ready = false
        changed = true
      } else if (m.type === 'side' && !r.queue && !g) {
        const teams = r.teams || 2,
          team = m.team ?? (p.id + 1) % teams
        const id = Array.from({ length: r.count }, (_, i) => i).find(
          (i) => i % teams === team && !r.players.some((pilot) => pilot.id === i),
        )
        if (id !== undefined) {
          p.id = id
          p.ready = false
          changed = true
        }
      }
      if (changed) p.last = m.action
    }
    if (!g && (r.fill || r.players.length === r.count) && r.players.every((pilot) => pilot.ready)) {
      const size = fieldSize(r.count, r.format)
      g = new Game(size, false, r.threeLives, r.teams, undefined, r.format, r.mapId)
      r.names = lineup(size, r.players)
      r.match++
      r.stepAt = now
      for (const b of g.bikes) b.bot = !r.players.some((seat) => seat.id === b.id)
      for (const seat of r.players) {
        seat.ready = false
        seat.boost = inputs[seat.token].boost
      }
      changed = true
    } else if (g && !r.over && step(r, g, inputs, now)) changed = true
    if (!changed && now - row.touched < 3000) return answer(code, r, p, g, m, inputs, now)
    // Keep concurrent inputs for existing seats. Only touch the keys for
    // a new seat or a removed one when committing a roster change.
    let expr = 'controls'
    const args: string[] = []
    for (const key of Object.keys(inputs))
      if (!r.players.some((v) => v.token === key)) {
        expr = 'json_remove(' + expr + ',?)'
        args.push('$."' + key + '"')
      }
    if (enter) {
      expr = 'json_set(' + expr + ',?,json(?))'
      args.push('$."' + token + '"', JSON.stringify(inputs[token]))
    }
    const updated = await db
      .prepare(
        `UPDATE rides SET controls=${expr}, queue_key=?, room=?, race=?, revision=revision+1,touched=? WHERE code=? AND revision=?`,
      )
      .bind(...args, queueKey(r), JSON.stringify(r), g ? saveGame(g) : null, now, code, revision)
      .run()
    if (updated.meta.changes)
      return m.type === 'leave' ? { type: 'left' } : answer(code, r, p, g, m, inputs, now)
  }
  return { type: 'retry' }
}
