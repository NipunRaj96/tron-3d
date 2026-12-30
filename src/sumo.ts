import { Vector3 } from 'three'
import type { MapId } from './maps.ts'
import { MAX_SPEED, slide, type Bike, type Game, contact, touching } from './sim.ts'

// Physics runs at 60 Hz. The dome is a circle on the riding surface.
// One state object per location keeps snapshots and replay history immutable.
export const DECK_RADIUS = 160
export const STAGES = [
  [40, 20],
  [32.5, 18],
  [25, 16],
  [17.5, 14],
  [11, 12],
  [6, 10],
  [3, 8],
]
export type Dome = {
  teams: number
  index: number
  x: number
  z: number
  radius: number
  deadline: number
  seed: number
}
export function validTeams(count: number, teams: number) {
  return (
    Number.isInteger(count) &&
    count >= 2 &&
    count <= 8 &&
    Number.isInteger(teams) &&
    teams >= 2 &&
    teams <= count &&
    count % teams === 0
  )
}
export function inside(d: Dome, p: { x: number; z: number }) {
  return (p.x - d.x) ** 2 + (p.z - d.z) ** 2 <= d.radius * d.radius
}
type Spot = { x: number; z: number }
// Radius is the limit for bike centres. Visuals inset the metal by a tyre's clearance.
// The sign of spin gives the direction of a turbine's moving rim in the x,z plane.
type Bumper = Spot & { half: number; r: number; spin: number }
const turbines: Bumper[] = [{ x: 0, z: 0, half: 0, r: 24, spin: 1 }]
const rails: Bumper[] = []
for (const side of [-1, 1]) {
  for (const z of [-65, 65]) turbines.push({ x: side * 65, z, half: 0, r: 12, spin: -1 })
  // Stagger the two openings to break up the straight shot between opposing starts.
  rails.push(
    { x: side * 54, z: side * 60, half: 27, r: 4, spin: 0 },
    { x: side * 54, z: -side * 40, half: 46, r: 4, spin: 0 },
  )
}
const empty: Bumper[] = []
export function sumoBumpers(mapId: MapId): readonly Bumper[] {
  return mapId === 'undertow' ? turbines : mapId === 'switchyard' ? rails : empty
}

function clearance(p: Spot, w: Bumper) {
  const dz = Math.max(0, Math.abs(p.z - w.z) - w.half)
  return Math.sqrt((p.x - w.x) ** 2 + dz * dz) - w.r
}
// Check an entire route segment against each capsule. Along the two flat
// sides the minimum is either an endpoint or a crossing of the centre line.
// For either rounded cap project its centre onto the proposed segment.
function clearPath(a: Spot, b: Spot, walls: readonly Bumper[], padding: number) {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    length2 = dx * dx + dz * dz || 1
  for (const w of walls) {
    const x = w.x - a.x,
      z = w.z - a.z
    if (w.half) {
      if (clearance(a, w) < padding || clearance(b, w) < padding) return false
      const t = x / dx
      if (t >= 0 && t <= 1 && Math.abs(z - dz * t) <= w.half) return false
    }
    for (let j = 0; j <= (w.half ? 1 : 0); j++) {
      const cap = z + (j ? 1 : -1) * w.half
      const t = Math.max(0, Math.min(1, (dx * x + dz * cap) / length2))
      if ((x - dx * t) ** 2 + (cap - dz * t) ** 2 < (w.r + padding) ** 2) return false
    }
  }
  return true
}
const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z)
// Build a small visibility graph once. Each bot can change sides of a
// barrier after a shove, without persistent state to synchronise or replay.
function routes(walls: readonly Bumper[]) {
  const points: Spot[] = []
  for (const w of walls) {
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) * Math.PI) / 4
      const z = Math.sin(a)
      points.push({ x: w.x + Math.cos(a) * (w.r + 7), z: w.z + Math.sign(z) * w.half + z * (w.r + 7) })
    }
  }
  const cost = points.map((a) => points.map((b) => (clearPath(a, b, walls, 2) ? distance(a, b) : Infinity)))
  for (let k = 0; k < points.length; k++)
    for (let i = 0; i < points.length; i++)
      for (let j = 0; j < points.length; j++) cost[i][j] = Math.min(cost[i][j], cost[i][k] + cost[k][j])
  return { points, cost }
}
type Paths = ReturnType<typeof routes>
const graphs = new Map<readonly Bumper[], Paths>()
function route(a: Spot, b: Spot, walls: readonly Bumper[]) {
  let padding = 2
  for (const w of walls) padding = Math.min(padding, Math.max(-1e-6, clearance(a, w) - 0.001))
  if (clearPath(a, b, walls, padding)) return { next: b, length: distance(a, b) }
  let graph = graphs.get(walls)
  if (!graph) graphs.set(walls, (graph = routes(walls)))
  const { points, cost } = graph
  const end = points.map((p) => (clearPath(p, b, walls, 2) ? distance(p, b) : Infinity))
  let next = b,
    length = Infinity
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    if (!clearPath(a, p, walls, padding)) continue
    let rest = Infinity
    for (let j = 0; j < points.length; j++) rest = Math.min(rest, cost[i][j] + end[j])
    const start = distance(a, p)
    if (start + rest < length) {
      length = start + rest
      next = p
    }
  }
  return { next, length }
}
export function location(teams: number, seed: number, previous?: Dome, mapId: MapId = 'helix'): Dome {
  const index = previous ? previous.index + 1 : 0
  const last = STAGES.length - 1
  const [size, seconds] = STAGES[Math.min(index, last)]
  // Sudden death. Keep closing in, so two careful riders cannot share it forever.
  const radius = index > last ? Math.max(1, size - (index - last) * 0.5) : size
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const walls = sumoBumpers(mapId)
  if (walls.length) {
    const at = (x: number, z: number) => ({
      teams,
      index,
      radius,
      x,
      z,
      deadline: (previous?.deadline ?? 0) + seconds * 60,
      seed,
    })
    if (!previous) {
      if (mapId === 'undertow') {
        const a = (Math.floor(random() * 4) * Math.PI) / 2 + (random() - 0.5) * 0.12
        const r = 76 + random() * 12
        return at(Math.cos(a) * r, Math.sin(a) * r)
      }
      return at(random() * 6 - 3, (random() < 0.5 ? -1 : 1) * (22 + random() * 46))
    }
    // Reserve braking room on both sides of the ring. Budget the detour
    // from the far edge of the last dome, not just a straight-line hop.
    const min = previous.radius + radius + 12
    const max = Math.min(132, seconds * 14)
    // On an unlucky seed, sweep the annulus at regular intervals instead
    // of accepting a longer hop or giving up clearance around the dome.
    for (let i = -96; i < 180 * 16; i++) {
      const a = i < 0 ? random() * Math.PI * 2 : ((i % 180) * Math.PI) / 90
      const r = min + (i < 0 ? random() : Math.floor(i / 180) / 15) * (max - min)
      const d = at(previous.x + Math.cos(a) * r, previous.z + Math.sin(a) * r)
      if (Math.hypot(d.x, d.z) + radius > DECK_RADIUS - 10 || walls.some((w) => clearance(d, w) < radius + 7))
        continue
      if (route(previous, d, walls).length + previous.radius <= seconds * 19) return d
    }
    throw Error('No reachable dome on ' + mapId)
  }
  // Leave a runway around every zone. Later centres must be reachable from
  // the far edge of the previous zone with time to steer and brake.
  let x = 0,
    z = 0
  for (let i = 0; i < 48; i++) {
    const a = random() * 2 * Math.PI
    const r = previous
      ? previous.radius + radius + 12 + random() * (Math.min(132, seconds * 14) - previous.radius - radius - 12)
      : 24 + random() * 50
    x = (previous?.x ?? 0) + Math.cos(a) * r
    z = (previous?.z ?? 0) + Math.sin(a) * r
    if (Math.hypot(x, z) + radius < DECK_RADIUS - 10) break
    if (i === 47 && previous) {
      const length = Math.hypot(previous.x, previous.z) || 1
      x = previous.x * (1 - r / length)
      z = previous.z * (1 - r / length)
    }
  }
  return { teams, index, radius, x, z, deadline: (previous?.deadline ?? 0) + seconds * 60, seed }
}
export function lineUp(b: Bike, count: number, teams: number) {
  b.team = b.id % teams
  const a = (b.team * 2 * Math.PI) / teams
  const offset = (Math.floor(b.id / teams) - (count / teams - 1) / 2) * 9
  b.d.set(Math.cos(a), 0, Math.sin(a))
  b.p.copy(b.d).multiplyScalar(-137)
  b.p.x -= b.d.z * offset
  b.p.z += b.d.x * offset
  b.old.copy(b.p)
  b.speed = 0
}
const up = new Vector3(0, 1, 0),
  normal = new Vector3(),
  relative = new Vector3()
const limit = (n: number, max: number) => Math.max(-max, Math.min(max, n))
function contain(b: Bike, mapId: MapId) {
  const r = b.p.length()
  if (r > DECK_RADIUS) {
    normal.copy(b.p).divideScalar(r)
    b.p.copy(normal).multiplyScalar(DECK_RADIUS)
    const speed = b.v.dot(normal)
    if (speed > 0) b.v.addScaledVector(normal, -speed * 1.38)
  }
  for (const w of sumoBumpers(mapId)) {
    const z = w.z + limit(b.p.z - w.z, w.half)
    const dx = b.p.x - w.x,
      dz = b.p.z - z
    const d2 = dx * dx + dz * dz
    if (d2 >= w.r * w.r) continue
    const d = Math.sqrt(d2)
    if (d < 1e-6) normal.set(1, 0, 0)
    else normal.set(dx / d, 0, dz / d)
    b.p.addScaledVector(normal, w.r - d)
    const speed = b.v.dot(normal)
    if (speed >= 0) continue
    b.v.addScaledVector(normal, -speed * (w.spin ? 1.55 : 1.35))
    if (w.spin) {
      // A powered rim carries an incoming bike along its tangent, with
      // limited grip. Grazing it repeatedly cannot build unbounded speed.
      const tangent = b.v.z * normal.x - b.v.x * normal.z
      const impulse = limit(w.spin * 24 - tangent, Math.min(15, -speed * 0.85))
      b.v.x -= normal.z * impulse
      b.v.z += normal.x * impulse
    }
    if (speed < -5) b.impact = Math.max(b.impact, 10)
  }
}
export const wake = (b: Bike) => (b.v.dot(b.d) < -0.5 ? 1.15 : -1.15)
export function drive(b: Bike, keys: number, mapId: MapId = 'helix') {
  b.old.copy(b.p)
  const gas = !!(keys & 1),
    brake = !!(keys & 2)
  const steer = Number(!!(keys & 8)) - Number(!!(keys & 4))
  b.turn += (steer - b.turn) * 0.28
  if (b.impact) b.impact--
  if (b.cooldown) b.cooldown--
  if (b.boost) b.boost--
  if (keys & 16 && b.cooldown === 0 && !brake) {
    b.boost = 48
    b.cooldown = 348
    b.v.addScaledVector(b.d, 11)
  }
  if (brake) b.boost = 0
  const forward = b.v.dot(b.d)
  // Latch a forward brake application through the stop. Only a fresh
  // press at rest (or continuing reverse) selects the reverse gear.
  b.brakeHeld = brake && (gas || b.brakeHeld || forward > 0)
  const oldSlip = b.slip
  slide(b, brake, steer, forward)
  // Steering needs rolling wheels. Backing up swings the nose the other way.
  const roll = limit(forward / 12, 1)
  const yaw = (-b.turn * roll * (3.95 - Math.min(1, Math.abs(forward) / 36) * 1.86)) / 60
  b.d.applyAxisAngle(up, yaw)
  // Turn with the wheels at speed. A collision releases grip briefly so an
  // impact from the side carries a rider across the boundary.
  // Resolve tyre forces in the rolling frame, then reapply rear slip.
  b.v.applyAxisAngle(up, b.impact ? yaw * 0.18 : yaw - oldSlip)
  const along = b.v.dot(b.d)
  const target = brake ? (b.brakeHeld ? 0 : -11) : gas || b.boost ? MAX_SPEED : 0
  const accel = brake && along > 0 ? 43 : b.boost ? 39 : gas ? 24 : brake ? 17 : 18
  const traction = b.impact ? 0.2 : 1
  const change = limit(target - along, (accel * traction) / 60)
  b.v
    .addScaledVector(b.d, -along)
    .multiplyScalar(b.impact ? 0.975 : 0.76)
    .addScaledVector(b.d, along + change)
  if (!b.impact) b.v.applyAxisAngle(up, b.slip)
  if ((!gas || brake) && !b.boost && b.v.lengthSq() < 0.004) b.v.set(0, 0, 0)
  b.v.clampLength(0, MAX_SPEED)
  b.p.addScaledVector(b.v, 1 / 60)
  contain(b, mapId)
  b.speed = b.v.clampLength(0, MAX_SPEED).length()
}
export function shove(a: Bike, b: Bike, tick: number, mapId: MapId = 'helix') {
  if (!touching(a, b)) return
  const delta = normal.copy(contact.normal)
  const overlap = Math.min(contact.depth, 0.72) * 0.51
  a.p.addScaledVector(delta, overlap)
  b.p.addScaledVector(delta, -overlap)
  const closing = relative.subVectors(b.v, a.v).dot(delta)
  if (closing > 0) {
    // Heavy bikes share momentum with almost no rebound. The rider driving in
    // is braced for the hit, so the slower one takes more of it and skids for
    // longer. Boost adds weight behind either side.
    const impulse = closing * 0.56
    const aPower = Math.max(0, -a.v.dot(delta)),
      bPower = Math.max(0, b.v.dot(delta))
    const brace = limit((aPower - bPower) / closing, 1) * 0.25
    a.v.addScaledVector(delta, impulse * (1 - brace) * (b.boost ? 1.28 : 1) * (a.boost ? 0.75 : 1))
    b.v.addScaledVector(delta, -impulse * (1 + brace) * (a.boost ? 1.28 : 1) * (b.boost ? 0.75 : 1))
    if (closing > 5) {
      a.impact = 12 + Math.round(56 * Math.max(0, -brace))
      b.impact = 12 + Math.round(56 * Math.max(0, brace))
      if (a.team !== b.team) {
        const victim = aPower > bPower ? b : a
        victim.pusher = victim === a ? b.id : a.id
        victim.pushedAt = tick
      }
    }
  }
  contain(a, mapId)
  contain(b, mapId)
  a.speed = a.v.clampLength(0, MAX_SPEED).length()
  b.speed = b.v.clampLength(0, MAX_SPEED).length()
}
// Approach the centre, then make short attacking runs. Aim back inside
// before the deadline. All acceleration, grip and boosts use player rules.
function bot(b: Bike, g: Game, d: Dome) {
  const left = (d.deadline - g.tick) / 60
  // Stagger charges and retreats. Keep moving after contact to avoid
  // eight bikes pressing nose to nose in the centre for a whole stage.
  const regroup = (g.tick + 43 * b.id) % 224 < 72 && left > 2.3
  const angle = b.id * 2.4 + d.index * 1.6 + (regroup ? Math.PI * 0.53 : 0)
  const lane = d.radius * (regroup ? 0.79 : g.skill === 0 ? 0.69 : 0.44)
  let x = d.x + Math.cos(angle) * lane,
    z = d.z + Math.sin(angle) * lane
  const gap = Math.hypot(d.x - b.p.x, d.z - b.p.z)
  let attacking = false
  if (!regroup && gap < d.radius + 9 && left > (g.skill === 0 ? 0.48 : g.skill === 1 ? 1.05 : 1.48)) {
    let nearest = Math.min(35, d.radius * 1.8 + 10)
    for (const o of g.bikes) {
      if (!o.alive || b.team === o.team || Math.hypot(o.p.x - d.x, o.p.z - d.z) > d.radius + 5) continue
      const dist = b.p.distanceTo(o.p)
      if (dist >= nearest) continue
      nearest = dist
      attacking = true
      const lead = Math.min(0.45, dist / 39) * (g.skill === 0 ? 0.25 : 1)
      x = o.p.x + o.v.x * lead
      z = o.p.z + o.v.z * lead
    }
  }
  const walls = sumoBumpers(g.mapId)
  if (walls.length && gap > d.radius && !clearPath(b.p, { x, z }, walls, 2)) {
    const { next } = route(b.p, d, walls)
    x = next.x
    z = next.z
    attacking = false
  }
  const dx = x - b.p.x,
    dz = z - b.p.z
  const heading = Math.atan2(dz * b.d.x - dx * b.d.z, dx * b.d.x + dz * b.d.z)
  const steer = heading > 0.09 ? 8 : heading < -0.09 ? 4 : 0
  const dist = Math.hypot(dx, dz)
  const v = b.v.dot(b.d)
  const stopping = Math.max(0, v) ** 2 / 76
  // Pinned against metal, a bike cannot roll, so it cannot turn. Back off first.
  // Each bot holds reverse for part of a repeating window, long enough to clear.
  const metal = b.p.length() > DECK_RADIUS - 9 || walls.some((w) => clearance(b.p, w) < 9)
  const pinned = metal && gap > d.radius
  if (pinned && (v < -0.5 || Math.abs(v) < 2) && (g.tick + 17 * b.id) % 90 < 45 && g.tick > 60)
    return (steer ^ 12) | 2
  if (!attacking && dist < 1.1) return v > 3 ? 3 : 0
  // Ride a tight arc round to face the target. A bike cannot turn at rest.
  if (Math.abs(heading) > 1.19) return steer | (v > 14 ? 3 : v < 9 ? 1 : 0)
  if (!attacking && dist < stopping + 0.8) return steer | (v > 3 ? 3 : 0)
  const turbo =
    Math.abs(heading) < 0.24 &&
    ((dist > 56 && gap > d.radius + 30) || (attacking && dist > 6 && dist < 22 && left > 2))
  const cruise = attacking ? 36 : gap > d.radius + 44 ? 48 : 32
  return steer | (v < cruise ? 1 : 0) | (turbo && v < 35 ? 16 : 0)
}
// Nobody made it inside. The bike nearest the ring takes it for its team.
function closest(live: Bike[], d: Dome) {
  const gaps = live.map((b) => Math.hypot(b.p.x - d.x, b.p.z - d.z))
  const best = Math.min(...gaps)
  const teams = new Set(live.filter((_, i) => gaps[i] < best + 1e-3).map((b) => b.team))
  return teams.size === 1 ? [...teams][0] : -1
}
export function sumoStep(g: Game, d: Dome) {
  const live = g.bikes.filter((b) => b.alive)
  const every = g.skill === 0 ? 13 : g.skill === 1 ? 6 : 3
  for (const b of live) {
    if (b.bot && (g.tick === 1 || g.tick % every === b.id % every)) b.keys = bot(b, g, d)
    drive(b, b.keys, g.mapId)
  }
  for (const b of live) for (const o of live) if (b.id < o.id) shove(b, o, g.tick, g.mapId)
  for (const b of g.bikes) {
    const t = b.trail
    while (t.length && g.tick - t[0].t >= 60) t.shift()
    if (!b.alive) continue
    g.stats[b.id].top = Math.max(g.stats[b.id].top, Math.round(b.speed * 3.6))
    // The light leaves whichever wheel is trailing, so reversing lays a clean line.
    if (g.tick % 2 === 0) t.push({ p: b.p.clone().addScaledVector(b.d, wake(b)), n: b.n.clone(), t: g.tick })
  }
  if (g.tick < d.deadline) return
  // Resolve the entire field at one fixed tick, after all contact impulses.
  const surviving = new Set<number>()
  for (const b of live) {
    if (inside(d, b.p)) {
      const stats = g.stats[b.id]
      stats.domes = (stats.domes ?? 0) + 1
      surviving.add(b.team)
      continue
    }
    b.alive = false
    b.lives = 0
    b.boost = 0
    const owner = g.tick - b.pushedAt <= 120 ? b.pusher : -1
    if (owner >= 0) g.stats[owner].kos++
    g.stats[b.id].falls++
    g.crashes.push({ owner, victim: b.id, at: g.elapsed })
  }
  if (surviving.size <= 1) {
    g.status = 'end'
    g.timer = 140
    g.winner = surviving.values().next().value ?? closest(live, d)
    if (g.winner >= 0) g.score[g.winner] = 1
  } else g.sumo = location(d.teams, d.seed, d, g.mapId)
}

// Project relative motion in the plane of the deck. Ignore a rider that's
// merely nearby, overtaking in another lane, or already moving away.
export function threat(me: Bike, other: Bike) {
  if (!me.alive || !other.alive || other.team === me.team) return 0
  const x = other.p.x - me.p.x,
    z = other.p.z - me.p.z
  const vx = other.v.x - me.v.x,
    vz = other.v.z - me.v.z
  const d2 = x * x + z * z,
    closing = -(x * vx + z * vz)
  if (d2 < 4 || d2 > 38 * 38 || closing <= 0 || closing * closing < 10 * 10 * d2) return 0
  const t = closing / (vx * vx + vz * vz)
  if (t > 0.86 || (x + t * vx) ** 2 + (z + t * vz) ** 2 > 3.6 ** 2) return 0
  return 1 - t
}
