import { bladeState, copyBlade, bladeStart, type Hunt } from './blade.ts'
import { gpState, copyGp, gpStart, type Grand } from './gp.ts'
import { parkourStart } from './parkour.ts'
import type { MapId } from './maps.ts'
import { deathStart, type DeathRace } from './death.ts'
import { Vector3 } from 'three'
import { type Bike, type Game, basin, ASPECT, quirk } from './sim.ts'
import { arenaFor } from './arena.ts'

export type Format = 'ctf' | 'race' | 'death' | 'blade' | 'parkour' | 'gp'
export const names = {
  ctf: 'Capture the Flag',
  race: 'Circuit Rush',
  death: 'Death Race',
  blade: 'Blade Run',
  parkour: 'Parkour',
  gp: 'Tron:GP',
}
export const TARGET = 3,
  CLOCK = 180 * 60,
  RETURN = 12 * 60,
  BASE = 129,
  PAD = 10
export const INNER = 96,
  OUTER = 161,
  SECTORS = 8,
  LAPS = 3,
  FINISH = SECTORS * LAPS
export const ARC = (Math.PI * 2) / SECTORS
// One shared start for all lanes, independent of respawns or reconnects.
// The ring gets longer, as the whole pack squeezes through its first two gaps.
export const CIRCUIT_TRAIL_START = 4 * 60,
  ROAD_TRAIL_START = 2 * 60
export function trailStartHint(tick: number, start: number) {
  const seconds = Math.ceil((start - tick) / 60)
  return seconds > 0 ? 'TRAILS IN ' + seconds + 's' : ''
}
export type Flag = { x: number; y: number; z: number; rider: number; back: number }
export type Flags = { kind: 'ctf'; flags: Flag[]; captures: number[] }
// `flip` swaps which team starts on the inside.
export type Circuit = { kind: 'race'; passed: number[]; flip: boolean }
export type Objective = Flags | Circuit | DeathRace | Hunt | Grand
export function home(team: number): Flag {
  return { x: team ? BASE : -BASE, y: 0, z: 0, rider: -1, back: 0 }
}
export function objectives(kind: Format, count: number): Objective {
  if (![2, 4, 8].includes(count)) throw Error('Select 1v1, 2v2 or 4v4')
  if (kind === 'ctf') return { kind, flags: [home(0), home(1)], captures: new Array(count).fill(0) }
  if (kind === 'blade') return bladeState()
  if (kind === 'gp') return gpState(count)
  if (kind === 'death' || kind === 'parkour')
    return { kind, passed: new Array(count).fill(0), flip: false, plan: 0 }
  if (kind === 'race') return { kind, passed: new Array(count).fill(0), flip: false }
  throw Error('Unknown format')
}
export function copyObjective(o?: Objective): Objective | undefined {
  if (!o) return
  if (o.kind === 'blade') return copyBlade(o)
  if (o.kind === 'gp') return copyGp(o)
  return o.kind !== 'ctf'
    ? { ...o, passed: o.passed.slice() }
    : { kind: o.kind, captures: o.captures.slice(), flags: o.flags.map((f) => ({ ...f })) }
}
const startLane = (id: number, count: number) =>
  count === 8 ? [3, 4, 7, 0, 1, 6, 5, 2][id] : count === 4 ? [1, 2, 3, 0][id] : id
// Two mirrored base runs. All racers start abreast on the same radial line.
export function grid(b: Bike, count: number, o: Objective, id: MapId = 'helix') {
  if (o.kind === 'blade') return bladeStart(b, count, o)
  if (o.kind === 'gp') return gpStart(b, count, id)
  if (o.kind === 'parkour') return parkourStart(b, count, o, id)
  if (o.kind === 'death') return deathStart(b, count, o)
  const lane = Math.floor(b.id / 2) - (count / 2 - 1) / 2
  if (o.kind === 'ctf') {
    const s = b.team ? -1 : 1
    b.p.set(-145 * s, 0, s * (lane * 16 + 7))
    b.d.set(s, 0, 0)
  } else {
    const a = o.passed[b.id] * ARC
    // Place the first pair in the middle, alternating inside and outside starts.
    const lane = startLane(b.id, count),
      laneIndex = o.flip ? count - 1 - lane : lane
    const r = b.phase
      ? channel(o.passed[b.id] % SECTORS, b.id, o.passed[b.id])
      : (INNER + OUTER) / 2 + (laneIndex - (count - 1) / 2) * 6.8
    b.p.set(Math.cos(a) * r, 0, Math.sin(a) * r)
    b.d.set(-Math.sin(a), 0, Math.cos(a))
  }
  b.old.copy(b.p)
}
// Solid sections of the slalom. Each tuple is a radial span. One opening
// splits into two routes at each double arrow. The meshes use these bounds too.
const spans = [
  [[96, 118]],
  [[135, 161]],
  [[121, 137]],
  [
    [96, 112],
    [149, 161],
  ],
  [[96, 129]],
  [[128, 161]],
  [
    [114, 125],
    [145, 161],
  ],
  [
    [96, 110],
    [128, 139],
  ],
]
export const barriers = spans.flatMap((row, i) =>
  row.map(([lo, hi]) => {
    const a = (i + 0.5) * ARC
    return { a, c: Math.cos(a), s: Math.sin(a), lo, hi }
  }),
)
export function blocked(b: Bike) {
  const { x, z } = b.p
  for (const w of barriers) {
    // At most 1.16 m per physics step, less than half the effective thickness.
    if (Math.abs(z * w.c - x * w.s) > 1.48) continue
    const r = x * w.c + z * w.s
    if (r > w.lo - 0.57 && r < w.hi + 0.57) return true
  }
  return false
}
export function rail(b: Bike) {
  const r = Math.hypot(b.p.x, b.p.z)
  if (r >= INNER && r <= OUTER) return
  const x = b.p.x / (r || 1),
    z = b.p.z / (r || 1)
  b.p.multiplyScalar((r < INNER ? INNER : OUTER) / (r || 1))
  const tangent = b.d.z * x - b.d.x * z >= 0 ? 1 : -1
  const inset = r < INNER ? 0.19 : -0.19
  b.d.set(-z * tangent + x * inset, 0, x * tangent + z * inset).normalize()
  // Scrub speed once per brush. A drifting bike would otherwise be pushed
  // back into the wall every tick and lose nearly everything.
  b.slip = 0
  if (!b.impact) b.speed *= 0.82
  b.impact = 8
}
export function crossed(b: Bike, passed: number) {
  const a = (passed + 1) * ARC,
    c = Math.cos(a),
    s = Math.sin(a)
  // Reject the opposite half of the line, reverse crossings and shortcuts.
  return b.p.x * c + b.p.z * s > 0 && b.old.z * c - b.old.x * s < -1e-7 && b.p.z * c - b.p.x * s >= -1e-7
}
export function progress(b: Bike, o: Circuit) {
  const a = Math.atan2(b.p.z, b.p.x) - o.passed[b.id] * ARC
  return o.passed[b.id] + Math.max(0, Math.min(0.999, Math.atan2(Math.sin(a), Math.cos(a)) / ARC))
}
export function finish(g: Game, winner: number) {
  g.status = 'end'
  g.timer = 140
  g.winner = winner
}
export function raceStep(g: Game, o: Circuit) {
  let winner = -1
  for (const b of g.bikes) {
    if (!b.alive || !crossed(b, o.passed[b.id])) continue
    o.passed[b.id]++
    g.score[b.team] = Math.max(g.score[b.team], o.passed[b.id])
    if (o.passed[b.id] === FINISH) {
      if (winner === -1) winner = b.team
      else if (winner !== b.team) winner = -2
    }
  }
  if (winner !== -1) finish(g, Math.max(-1, winner))
}

export function atHome(f: Flag) {
  return f.rider === -1 && !f.back
}
export function flagPosition(g: Game, f: Flag) {
  return f.rider < 0 ? f : g.bikes[f.rider].p
}
function within(b: Bike, f: Flag, radius: number) {
  return (
    b.alive &&
    !b.phase &&
    !b.air &&
    (b.p.x - f.x) ** 2 + (b.p.z - f.z) ** 2 < radius * radius &&
    Math.abs(b.p.y - f.y) < 4
  )
}
function drop(b: Bike, g: Game): Flag {
  // Project a shattered rider onto the reachable floor, including the basin.
  const dist = Math.hypot(b.p.x, b.p.z)
  const shrink = Math.min(1, 155 / (dist || 1))
  let x = b.p.x * shrink,
    z = b.p.z * shrink
  // Riders often go down against a stack. Roll the flag clear of it, or nobody
  // could ride close enough to pick it up.
  for (const p of [...arenaFor(g.mapId).posts, ...arenaFor(g.mapId).posts]) {
    const dx = x - p.x,
      dz = z - p.z,
      d = Math.hypot(dx, dz),
      room = p.r + 6.5
    if (d >= room) continue
    x = p.x + (d > 0.01 ? dx / d : 1) * room
    z = p.z + (d > 0.01 ? dz / d : 0) * room
  }
  return { x, y: basin(Math.hypot(x, z * ASPECT)), z, rider: -1, back: g.tick + RETURN }
}
export function flagStep(g: Game, o: Flags) {
  // Resolve both drops and returns before awarding any capture.
  for (let team = 0; team < 2; team++) {
    let f = o.flags[team]
    if (f.rider >= 0 && !g.bikes[f.rider].alive) f = o.flags[team] = drop(g.bikes[f.rider], g)
    if (f.back && (f.back <= g.tick || g.bikes.some((b) => b.team === team && within(b, f, 6)))) {
      o.flags[team] = home(team)
      continue
    }
    if (f.rider >= 0) continue
    const thief = g.bikes.find((b) => b.team !== team && within(b, f, f.back ? 6 : PAD))
    if (thief) {
      f.rider = thief.id
      f.back = 0
    }
  }
  for (const team of [0, 1]) {
    const own = o.flags[team],
      enemy = o.flags[1 - team]
    if (enemy.rider < 0 || !atHome(own)) continue
    const carrier = g.bikes[enemy.rider]
    if (!within(carrier, own, PAD)) continue
    o.captures[carrier.id]++
    o.flags[1 - team] = home(1 - team)
    g.score[team]++
  }
  if (g.tick >= CLOCK || g.score.includes(TARGET))
    finish(g, g.score[0] === g.score[1] ? -1 : Number(g.score[1] > g.score[0]))
}

function channel(sector: number, seat: number, passed: number, plan = 0) {
  // The two rivals in a pair trade lines from one match to the next.
  const id = seat ^ (plan & 1)
  const drift = (((id * 5 + passed * 3 + (plan >> 1)) % 7) - 3) * 1.58
  const outer = (id + Math.floor(passed / SECTORS)) % 2
  return [132, 115, outer ? 149 : 109, 130, 144, 111, outer ? 135 : 105, outer ? 151 : 119][sector] + drift
}
// Aim at the next open channel. Re-evaluate only on the bot's reaction tick.
export function circuitAim(b: Bike, o: Circuit, target: Vector3, plan = 0) {
  const passed = o.passed[b.id]
  const a = Math.atan2(b.p.z, b.p.x)
  const sector = Math.floor(a / ARC + SECTORS + 0.46) % SECTORS
  const goal = channel(sector, b.id, passed, plan)
  const r = Math.hypot(b.p.x, b.p.z)
  const upcoming = (sector + 0.5) * ARC - a
  const distance = Math.max(0, Math.atan2(Math.sin(upcoming), Math.cos(upcoming)) * r)
  const turn = Math.max(-0.85, Math.min(0.85, (goal - r) / Math.max(16, distance * 0.8)))
  target.set(-Math.sin(a) + turn * Math.cos(a), 0, Math.cos(a) + turn * Math.sin(a))
  return Math.abs(goal - r) > 9 && distance < b.speed * 1.3
}
export function flagAim(b: Bike, g: Game, o: Flags, target: Vector3) {
  const own = o.flags[b.team],
    enemy = o.flags[1 - b.team],
    carrying = enemy.rider === b.id
  const lone = !g.bikes.some((other) => other !== b && other.team === b.team && other.alive)
  const guard = b.id >> 1 === (g.bikes.length > 4 ? 1 + (g.seed % 3) : 1)
  if (own.back && (guard || carrying || lone)) {
    target.set(own.x, own.y, own.z)
  } else if (own.rider >= 0 && (!carrying || lone)) {
    const thief = g.bikes[own.rider]
    target.copy(thief.p).addScaledVector(thief.d, Math.min(26, b.p.distanceTo(thief.p) * 0.5))
  } else if (carrying) {
    const x = b.team ? BASE : -BASE
    target.set(x, 0, 0)
    if (!atHome(own) && Math.abs(x - b.p.x) < 30) target.z = b.p.z > 0 ? -37 : 37
  } else if (enemy.rider >= 0 || (guard && atHome(own))) {
    const rivals = g.bikes.filter((o) => o.alive && o.team !== b.team)
    const teammate = enemy.rider >= 0 ? g.bikes[enemy.rider] : b
    const nearest = rivals.sort(
      (p, q) => teammate.p.distanceToSquared(p.p) - teammate.p.distanceToSquared(q.p),
    )[0]
    if (nearest)
      target.copy(nearest.p).addScaledVector(nearest.d, Math.min(23, b.p.distanceTo(nearest.p) * 0.55))
    else target.copy(teammate.p).addScaledVector(teammate.d, 31)
  } else {
    target.set(enemy.x, enemy.y, enemy.z)
    if (!enemy.back && Math.abs(b.p.x - enemy.x) > 88)
      // Bots choose a side per match, and a new line after every capture.
      target.z =
        ((g.seed >> b.id) & 1 ? -1 : 1) * (b.id >= 4 ? 42 : 12 + quirk(g, b.id, g.score[0] + g.score[1]) * 30)
  }
  target.sub(b.p)
}
