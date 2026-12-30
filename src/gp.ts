import type { Bike, Game } from './sim.ts'
import { bounce, clamp, moveFlat, yawRate } from './sim.ts'
import { finish } from './objectives.ts'
import { gpTracks, maps } from './maps.ts'
export { gpTracks }

// Tron:GP. Closed road circuits, eight riders and no lethal light. The corner
// types come from real motorcycle circuits, but every layout and name is ours.
export type GpId = (typeof gpTracks)[number]
export const isGp = (id: string): id is GpId => (gpTracks as readonly string[]).includes(id)
// Every race has eight bikes. Bots take the ones without a player.
export const fieldSize = (count: number, format?: string) => (format === 'gp' ? 8 : count)
// Tracks open one at a time, and a rider brings their own progress to a room.
export function gpLocked(mapId: string | undefined, level = 0) {
  const need = gpTracks.indexOf(mapId as GpId)
  if (need <= level) return ''
  return (
    maps[mapId as GpId][0] +
    ' is still locked for you. Finish in the top 3 on ' +
    maps[gpTracks[need - 1]][0] +
    ' to unlock it.'
  )
}
export type Grand = {
  kind: 'gp'
  // Sectors cleared by each rider, counted from the start line. The grid is behind it.
  passed: number[]
  done: number[]
  // Finishing ticks, by rider.
  times: number[]
}
export const HALF = 9,
  WALL = 17,
  GP_SECTORS = 16,
  // Seconds left to finish once the winner is home.
  GRACE = 25 * 60

// Corners as [x, z, radius]. Straights join them. Heights are [lap share, metres].
type Layout = { laps: number; corners: number[][]; hills: number[][] }
const layouts: Record<GpId, Layout> = {
  // Few corners, long straights, heavy braking.
  redline: {
    laps: 3,
    corners: [
      [280, 0, 36],
      [460, 360, 17],
      [130, 300, 26],
      [170, 170, 30],
      [-20, 130, 36],
      [-130, 220, 30],
      [-230, 0, 30],
    ],
    hills: [
      [0, 0],
      [0.12, 3],
      [0.32, 17],
      [0.55, 9],
      [0.75, 2],
      [1, 0],
    ],
  },
  // Fast sweepers along the water, with one hairpin.
  seabreak: {
    laps: 3,
    corners: [
      [260, 0, 70],
      [360, 230, 90],
      [230, 420, 55],
      [90, 280, 60],
      [-20, 430, 24],
      [-190, 340, 45],
      [-110, 160, 60],
      [-300, 110, 40],
      [-260, 0, 30],
    ],
    hills: [
      [0, 0],
      [0.2, 5],
      [0.45, 1],
      [0.65, 11],
      [0.85, 6],
      [1, 0],
    ],
  },
  // A flowing chain of left and right turns.
  northlight: {
    laps: 2,
    corners: [
      [300, 0, 40],
      [420, 120, 30],
      [310, 230, 28],
      [430, 350, 26],
      [300, 460, 34],
      [190, 340, 36],
      [70, 450, 28],
      [-50, 340, 30],
      [60, 220, 26],
      [-60, 130, 28],
      [-180, 240, 24],
      [-300, 130, 28],
      [-220, 0, 30],
    ],
    hills: [
      [0, 0],
      [0.3, 6],
      [0.5, 1],
      [0.7, 8],
      [1, 0],
    ],
  },
  // Chicanes over rolling hills.
  sunhill: {
    laps: 2,
    corners: [
      [380, 0, 30],
      [380, 95, 30],
      [250, 95, 32],
      [200, 190, 32],
      [80, 150, 30],
      [20, 260, 30],
      [180, 300, 36],
      [330, 210, 40],
      [430, 330, 30],
      [250, 430, 30],
      [60, 390, 40],
      [-70, 270, 28],
      [-160, 410, 24],
      [-280, 250, 34],
      [-240, 0, 34],
    ],
    hills: [
      [0, 6],
      [0.12, 0],
      [0.3, 14],
      [0.42, 2],
      [0.55, 16],
      [0.72, 3],
      [0.88, 12],
      [1, 6],
    ],
  },
  // Uphill hairpin, quick esses, one very long straight, then a tight stadium.
  starfall: {
    laps: 2,
    corners: [
      [360, 0, 16],
      [210, 110, 30],
      [260, 210, 26],
      [350, 240, 26],
      [330, 340, 24],
      [440, 390, 22],
      [400, 510, 18],
      [-330, 480, 16],
      [-130, 380, 22],
      [-250, 290, 20],
      [-110, 210, 20],
      [-210, 110, 22],
      [-340, 130, 24],
      [-320, 0, 24],
    ],
    hills: [
      [0, 0],
      [0.08, 14],
      [0.2, 5],
      [0.35, 9],
      [0.6, 0],
      [0.8, 7],
      [1, 0],
    ],
  },
  // Hairpin after hairpin, and a blind drop through a left and a right.
  plunge: {
    laps: 2,
    corners: [
      [330, 0, 15],
      [230, 100, 16],
      [330, 200, 20],
      [210, 290, 18],
      [340, 390, 16],
      [210, 470, 18],
      [130, 330, 15],
      [50, 420, 14],
      [-30, 310, 15],
      [-110, 440, 16],
      [-240, 390, 16],
      [-160, 250, 15],
      [-300, 190, 14],
      [-170, 95, 15],
      [-340, 60, 14],
      [-330, 0, 14],
    ],
    hills: [
      [0, 0],
      [0.25, 9],
      [0.52, 26],
      [0.6, 24],
      [0.66, 7],
      [0.85, 3],
      [1, 0],
    ],
  },
}
export type Track = {
  laps: number
  length: number
  // Evenly spaced samples of the centre line: position, unit tangent, distance
  // from the start, and curvature (positive to the right).
  n: number
  x: Float64Array
  y: Float64Array
  z: Float64Array
  tx: Float64Array
  tz: Float64Array
  k: Float64Array
}
function build({ laps, corners, hills }: Layout): Track {
  const n = corners.length
  const bends = corners.map(([x, z, r], i) => {
    const [ax, az] = corners[(i + n - 1) % n],
      [bx, bz] = corners[(i + 1) % n]
    const from = Math.atan2(z - az, x - ax),
      to = Math.atan2(bz - z, bx - x)
    const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from))
    return { x, z, r, from, to, turn, cut: r * Math.tan(Math.abs(turn) / 2) }
  })
  // Lay the exact line first, then resample it at an even spacing.
  const line: number[][] = []
  bends.forEach((b, i) => {
    const a = bends[(i + n - 1) % n]
    const sx = a.x + Math.cos(a.to) * a.cut,
      sz = a.z + Math.sin(a.to) * a.cut
    const ex = b.x - Math.cos(b.from) * b.cut,
      ez = b.z - Math.sin(b.from) * b.cut
    // The start line is partway down the first straight, with the grid behind it.
    for (let j = 0; j < 40; j++) line.push([sx + ((ex - sx) * j) / 40, sz + ((ez - sz) * j) / 40, 0])
    const side = Math.sign(b.turn),
      cx = ex - Math.sin(b.from) * side * b.r,
      cz = ez + Math.cos(b.from) * side * b.r
    for (let j = 0; j < 40; j++) {
      const a = b.from + (b.turn * j) / 40
      line.push([cx + Math.sin(a) * side * b.r, cz - Math.cos(a) * side * b.r, side / b.r])
    }
  })
  line.push(...line.splice(0, 18))
  const at = [0]
  line.forEach(([x, z], i) => {
    const [bx, bz] = line[(i + 1) % line.length]
    at.push(at[i] + Math.hypot(bx - x, bz - z))
  })
  const length = at[line.length],
    count = Math.round(length / 4)
  const make = () => new Float64Array(count)
  const t: Track = {
    laps,
    length,
    n: count,
    x: make(),
    y: make(),
    z: make(),
    tx: make(),
    tz: make(),
    k: make(),
  }
  for (let i = 0, j = 0; i < count; i++) {
    const s = (i * length) / count
    while (at[j + 1] < s) j++
    const f = (s - at[j]) / (at[j + 1] - at[j] || 1),
      a = line[j],
      b = line[(j + 1) % line.length]
    t.x[i] = a[0] + (b[0] - a[0]) * f
    t.z[i] = a[1] + (b[1] - a[1]) * f
    t.k[i] = a[2]
    const share = i / count
    const h = hills.findIndex((q) => q[0] > share),
      [s0, y0] = hills[h - 1],
      [s1, y1] = hills[h]
    t.y[i] = y0 + ((y1 - y0) * (1 - Math.cos((Math.PI * (share - s0)) / (s1 - s0)))) / 2
  }
  for (let i = 0; i < count; i++) {
    const a = (i + count - 1) % count,
      b = (i + 1) % count
    const dx = t.x[b] - t.x[a],
      dz = t.z[b] - t.z[a],
      d = Math.hypot(dx, dz)
    t.tx[i] = dx / d
    t.tz[i] = dz / d
  }
  return t
}
const cache = new Map<string, Track>()
export function gpTrack(id: string): Track {
  let t = cache.get(id)
  if (!t) cache.set(id, (t = build(layouts[id as GpId])))
  return t
}
export type Spot = { i: number; s: number; off: number; y: number; slope: number; tx: number; tz: number }
// Nearest point on the centre line. `s` is the lap share from 0 to 1 and `off`
// the distance to the right of the line.
export function locate(t: Track, x: number, z: number): Spot {
  let i = 0,
    best = Infinity
  for (let j = 0; j < t.n; j++) {
    const d = (t.x[j] - x) ** 2 + (t.z[j] - z) ** 2
    if (d >= best) continue
    best = d
    i = j
  }
  let along = (x - t.x[i]) * t.tx[i] + (z - t.z[i]) * t.tz[i]
  if (along < 0) {
    i = (i + t.n - 1) % t.n
    along = (x - t.x[i]) * t.tx[i] + (z - t.z[i]) * t.tz[i]
  }
  const j = (i + 1) % t.n,
    gap = t.length / t.n,
    f = clamp(along / gap)
  const tx = t.tx[i] + (t.tx[j] - t.tx[i]) * f,
    tz = t.tz[i] + (t.tz[j] - t.tz[i]) * f,
    l = Math.hypot(tx, tz)
  const cx = t.x[i] + (t.x[j] - t.x[i]) * f,
    cz = t.z[i] + (t.z[j] - t.z[i]) * f
  return {
    i,
    s: ((i + f) / t.n) % 1,
    off: ((z - cz) * tx - (x - cx) * tz) / l,
    y: t.y[i] + (t.y[j] - t.y[i]) * f,
    slope: (t.y[j] - t.y[i]) / gap,
    tx: tx / l,
    tz: tz / l,
  }
}
export function gpState(count: number): Grand {
  return { kind: 'gp', passed: Array(count).fill(-1), done: [], times: Array(count).fill(0) }
}
export function copyGp(o: Grand): Grand {
  return { kind: 'gp', passed: o.passed.slice(), done: o.done.slice(), times: o.times.slice() }
}
const gridSlot = (id: number, count: number) => (count === 8 ? (id * 3 + 5) % 8 : id)
export function gpStart(b: Bike, count: number, id: string) {
  const t = gpTrack(id)
  b.team = b.id
  // Two staggered columns. The host starts sixth and has places to win.
  const slot = gridSlot(b.id, count)
  const back = 7 + slot * 5.5
  const i = Math.round(t.n - (back * t.n) / t.length)
  const side = slot % 2 ? 3.6 : -3.6
  b.p.set(t.x[i] - t.tz[i] * side, t.y[i], t.z[i] + t.tx[i] * side)
  b.d.set(t.tx[i], 0, t.tz[i])
  b.old.copy(b.p)
}
export function gpMove(b: Bike, keys: number, id: string) {
  const t = gpTrack(id),
    { p, d, n } = b
  moveFlat(b, keys)
  const at = locate(t, p.x, p.z)
  const out = Math.abs(at.off)
  // Gravel. Running wide costs speed, not the race.
  if (out > HALF + 0.8 && b.speed > 24) b.speed -= 0.62
  if (out > WALL) {
    const side = Math.sign(at.off),
      push = out - WALL
    p.x += at.tz * side * push
    p.z -= at.tx * side * push
    // Slide along the barrier, turned slightly back towards the road.
    const way = d.x * at.tx + d.z * at.tz >= 0 ? 1 : -1
    d.set(at.tx * way + at.tz * side * 0.2, 0, at.tz * way - at.tx * side * 0.2)
    b.slip = 0
    if (!b.impact) b.speed *= 0.72
    b.impact = 8
  }
  p.y = at.y
  n.set(-at.tx * at.slope, 1, -at.tz * at.slope).normalize()
  d.projectOnPlane(n).normalize()
}
const sector = (s: number) => Math.floor(s * GP_SECTORS) % GP_SECTORS
export function gpProgress(b: Bike, o: Grand, id: string) {
  const { s } = locate(gpTrack(id), b.p.x, b.p.z)
  const passed = o.passed[b.id]
  // Rolling back over a sector line must not look like a jump forwards.
  const ahead = (((sector(s) - passed) % GP_SECTORS) + GP_SECTORS) % GP_SECTORS
  const part = (s * GP_SECTORS) % 1
  return ahead === 0 ? passed + part : ahead === GP_SECTORS - 1 ? passed - 1 + part : passed
}
// Riders in race order. Finishers first, then by distance covered.
export function gpOrder(g: Game, o: Grand) {
  const far = g.bikes.map((b) => gpProgress(b, o, g.mapId))
  return g.bikes
    .map((b) => b.id)
    .sort((a, b) => {
      const i = o.done.indexOf(a),
        j = o.done.indexOf(b)
      return i >= 0 || j >= 0 ? (i < 0 ? 1 : j < 0 ? -1 : i - j) : far[b] - far[a]
    })
}
export const gpLap = (o: Grand, id: number, laps: number) =>
  Math.max(1, Math.min(laps, Math.floor(o.passed[id] / GP_SECTORS) + 1))

// Two tracks each for Rookie, Standard and Expert bots.
export const gpSkill = (id: string) => Math.floor(gpTracks.indexOf(id as GpId) / 2)
// How hard the bots push. It rises with their skill and with each track.
export function gpPace(g: Game, id: number) {
  const level = gpTracks.indexOf(g.mapId as GpId)
  const form = ((g.seed % 1009) * 0.61803 + id * 0.37) % 1
  return 0.7 + g.skill * 0.055 + level * 0.018 + (form - 0.5) * 0.07
}
export function gpInput(b: Bike, g: Game, o: Grand, pace = gpPace(g, b.id)) {
  // Nobody reacts to the lights on the same tick.
  if (b.bot && g.tick < 2 + (((g.seed % 1009) * 0.27 + b.id * 0.618 * 1.7) % 1) * 22) return 0
  const t = gpTrack(g.mapId),
    at = locate(t, b.p.x, b.p.z),
    gap = t.length / t.n
  // Brake for the slowest corner that is close enough to matter.
  let limit = Math.min(69, 74 * pace)
  for (let j = 0; j < 42; j++) {
    const k = Math.abs(t.k[(at.i + j) % t.n])
    if (!k) continue
    const corner = (pace * 1.04 * 3.67) / (k * 0.92 + 0.039)
    limit = Math.min(limit, Math.sqrt(corner * corner + 2 * 27 * pace * Math.max(0, j * gap - 5)))
  }
  const look = 7 + b.speed * 0.36,
    ahead = (at.i + Math.round(look / gap)) % t.n
  // Cut towards the inside of the bend and keep a lane of one's own elsewhere.
  let bend = 0
  for (let j = -3; j <= 5; j++) bend += t.k[(ahead + j + t.n) % t.n] / 9
  // Leave the grid in one's own column. Lanes only spread out once up to speed.
  const slot = gridSlot(b.id, g.bikes.length),
    column = slot % 2 ? 1 : -1
  const launch = g.tick < 240 && Math.max(0, o.passed[b.id]) < 2
  let lane = clamp(bend * 190, -5.6, 5.6) || column * (launch ? 3.6 : 1.8 + (slot >> 1) * 1.4)
  for (const r of g.bikes) {
    if (r === b) continue
    const dx = r.p.x - b.p.x,
      dz = r.p.z - b.p.z
    const front = dx * at.tx + dz * at.tz,
      right = dz * at.tx - dx * at.tz,
      closing = b.speed - r.speed
    if (front < 0.5 || Math.abs(right) > 2.6) continue
    // Queue behind a slower starter rather than swerve across the pack. Go
    // round one who has not moved at all.
    const queue = launch && (r.speed > 6 || g.tick < 50)
    if (queue && front < 8 + b.speed * 0.12 && closing > 0) limit = Math.min(limit, r.speed)
    if (queue || front > 6 + closing * 1.6 || (closing < 1 && r.speed > 6)) continue
    // Pass on the side already leaned to, unless there is no road left there.
    const side = Math.abs(right) < 0.4 ? column : right > 0 ? -1 : 1
    lane = at.off + right + side * 4.2
    if (Math.abs(lane) > HALF - 1.4) lane = at.off + right - side * 4.2
    break
  }
  lane = clamp(lane, -HALF + 1.6, HALF - 1.6)
  const x = t.x[ahead] - t.tz[ahead] * lane - b.p.x,
    z = t.z[ahead] + t.tx[ahead] * lane - b.p.z
  // The bars take a moment to come back, so let go before the nose is there.
  const off = Math.atan2(z * b.d.x - x * b.d.z, x * b.d.x + z * b.d.z) - b.turn * yawRate(b.speed, 0, 0) * 0.1
  const steer = Math.abs(off) < 0.04 ? 0 : off > 0 ? 8 : 4
  const boost = !b.cooldown && limit > b.speed + 14 && b.speed > 20 && Math.abs(off) < 0.1 && g.skill > 0
  return steer | (b.speed > limit + 3 ? 2 : b.speed < limit ? 1 : 0) | (boost ? 16 : 0)
}
export function gpStep(g: Game, o: Grand) {
  const t = gpTrack(g.mapId),
    total = t.laps * GP_SECTORS
  const every = [7, 5, 3][g.skill]
  for (const b of g.bikes) {
    const home = o.done.includes(b.id)
    // Bikes roll on by themselves after the flag.
    if ((b.bot || home) && (home || g.tick === 1 || g.tick % every === b.id % every))
      b.keys = gpInput(b, g, o, home ? 0.6 : undefined)
    gpMove(b, b.keys, g.mapId)
    const stats = g.stats[b.id]
    stats.top = Math.max(stats.top, Math.round(b.speed * 3.6))
  }
  for (const b of g.bikes) for (const r of g.bikes) if (b.id < r.id) bounce(b, r)
  for (const b of g.bikes) {
    const { s } = locate(t, b.p.x, b.p.z)
    const next = (((o.passed[b.id] + 1) % GP_SECTORS) + GP_SECTORS) % GP_SECTORS
    if (sector(s) !== next || o.done.includes(b.id)) continue
    o.passed[b.id]++
    if (o.passed[b.id] < total) continue
    o.done.push(b.id)
    o.times[b.id] = g.tick
  }
  g.score = o.passed.map((n) => Math.max(0, n))
  // Nobody waits for bots. Riders still out are placed by distance.
  const racing = g.bikes.some((b) => !b.bot && !o.done.includes(b.id))
  const people = g.bikes.some((b) => !b.bot)
  const late = o.done.length && g.tick > o.times[o.done[0]] + GRACE
  if (o.done.length === g.bikes.length || late || (people && !racing)) {
    const order = gpOrder(g, o)
    o.done = order
    finish(g, order[0])
  }
}
