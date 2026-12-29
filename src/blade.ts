import type { Bike, Game } from './sim.ts'
export type Beam = {
  by: number
  target: number
  x: number
  y: number
  z: number
  tx: number
  ty: number
  tz: number
  fire: number
}
export type Blade = {
  by: number
  target: number
  x: number
  y: number
  z: number
  dx: number
  dy: number
  dz: number
  t: number
}
export type Hunt = { kind: 'blade'; armed: boolean[]; next: number[]; beams: Beam[]; shots: Blade[] }
export function bladeState(count: number): Hunt {
  return { kind: 'blade', armed: Array(count).fill(false), next: Array(count).fill(180), beams: [], shots: [] }
}
export function copyBlade(o: Hunt): Hunt {
  return {
    kind: 'blade',
    armed: o.armed.slice(),
    next: o.next.slice(),
    beams: o.beams.map((a) => ({ ...a })),
    shots: o.shots.map((a) => ({ ...a })),
  }
}
import { bounce, clamp, moveFlat } from './sim.ts'
import { finish } from './objectives.ts'

// Bastion. The elevated red causeway descends onto the blue interceptor deck.
// All measurements are in metres, and all clocks are in host simulation ticks.
export const BLADE_TIME = 105 * 60,
  BLADE_FINISH = 220,
  DECK = 8,
  EDGE = 28,
  RAMP_END = 255,
  BLADE_SPEED = 1.92
export const LIMIT_X = 310,
  LIMIT_Z = 126,
  START_X = -258
export const bulkheads = [
  { x: -177, lo: -28, hi: -4 },
  { x: -104, lo: 4, hi: 28 },
  { x: -27, lo: -28, hi: -12 },
  { x: -27, lo: 12, hi: 28 },
  { x: 43, lo: -9, hi: 9 },
  { x: 119, lo: -28, hi: -3 },
  { x: 184, lo: 4, hi: 28 },
]
export const shields = [-212, -132, -46, 60, 153]
export const railHeight = (x: number) => DECK * clamp((RAMP_END - x) / (RAMP_END - BLADE_FINISH))
export function bladeStart(b: Bike, count: number) {
  const lane = Math.floor(b.id / 2)
  if (b.team) {
    b.p.set(START_X, DECK, (lane - (count / 2 - 1) / 2) * 7)
    b.d.set(1, 0, 0)
  } else {
    const side = lane % 2 ? -1 : 1
    b.p.set(-80 + lane * 77, 0, side * (83 + lane * 5))
    b.d.set(-0.72, 0, -side).normalize()
  }
  b.old.copy(b.p)
}
function kick(b: Bike, ax: 'x' | 'z', toward: number) {
  if (b.d[ax] * toward >= 0) return
  b.d[ax] = toward * Math.max(0.15, Math.abs(b.d[ax]) * 0.6)
  b.d.normalize()
  if (!b.impact) b.speed *= 0.72
  b.impact = 8
}
// Same bounded surface for local play, authority and client-side prediction.
// Finishing is an individual award. A rider must still descend the ramp.
export function bladeMove(b: Bike, keys: number, o: Hunt) {
  b.n.set(0, 1, 0)
  b.d.y = 0
  b.d.normalize()
  moveFlat(b, keys)
  const p = b.p
  if (b.team && (!o.armed[b.id] || b.old.y > 0)) {
    if (p.x < START_X - 10) {
      p.x = START_X - 10
      kick(b, 'x', 1)
    }
    if (Math.abs(p.z) > EDGE - 1) {
      p.z = Math.sign(p.z) * (EDGE - 1)
      kick(b, 'z', -Math.sign(p.z))
    }
    if (o.armed[b.id] && p.x < BLADE_FINISH) {
      p.x = BLADE_FINISH
      kick(b, 'x', 1)
    }
    p.y = railHeight(p.x)
    if (p.x > BLADE_FINISH && p.x < RAMP_END) {
      b.n.set(DECK / (RAMP_END - BLADE_FINISH), 1, 0).normalize()
      b.d.projectOnPlane(b.n).normalize()
    }
    return
  }
  p.y = 0
  if (Math.abs(p.x) > LIMIT_X) {
    p.x = Math.sign(p.x) * LIMIT_X
    kick(b, 'x', -Math.sign(p.x))
  }
  if (Math.abs(p.z) > LIMIT_Z) {
    p.z = Math.sign(p.z) * LIMIT_Z
    kick(b, 'z', -Math.sign(p.z))
  }
  if (p.x > START_X - 13 && p.x < RAMP_END && Math.abs(p.z) < EDGE + 1) {
    if (b.old.x >= RAMP_END) {
      p.x = RAMP_END
      kick(b, 'x', 1)
    } else if (b.old.x <= START_X - 13) {
      p.x = START_X - 13
      kick(b, 'x', -1)
    } else {
      const side = Math.sign(b.old.z) || 1
      p.z = side * (EDGE + 1)
      kick(b, 'z', side)
    }
  }
}
export function bladeBlocked(x: number, z: number) {
  return bulkheads.some((w) => Math.abs(w.x - x) < 2.8 && z > w.lo - 0.75 && z < w.hi + 0.75)
}
// The illuminated panels break line of sight. Shots between different sides
// of the lower track cannot go through the upper roadway.
export function screened(x: number, z: number, tx: number, tz: number, lower: boolean) {
  if (Math.abs(z - tz) < 0.001) return false
  if (lower && Math.sign(z) !== Math.sign(tz)) {
    const cross = x + ((tx - x) * z) / (z - tz)
    if (cross > START_X - 12 && cross < RAMP_END) return true
  }
  for (const side of [-EDGE, EDGE]) {
    const t = (side - z) / (tz - z)
    if (t <= 0 || t >= 1) continue
    const at = x + (tx - x) * t
    if (shields.some((post) => Math.abs(at - post) < 12)) return true
  }
  return false
}
export function closestRival(g: Game, b: Bike, forward = -1, reach = Infinity) {
  let best: Bike | undefined,
    distance = reach
  for (const r of g.bikes) {
    if (!r.alive || r.team === b.team) continue
    const dx = r.p.x - b.p.x,
      dz = r.p.z - b.p.z,
      len = Math.hypot(dx, dz)
    if (len >= distance || dx * b.d.x + dz * b.d.z < len * forward) continue
    best = r
    distance = len
  }
  return best
}
export function nextOpening(b: Bike) {
  const w = bulkheads.find((w) => w.x > b.p.x - 3)
  if (!w) return { x: BLADE_FINISH + 16, z: 0 }
  const lane = Math.floor(b.id / 2) % 2 ? -1 : 1
  const offset = (Math.floor(b.id / 2) - 1.5) * 1.6
  const z = w.x === -27 ? 0 : w.x === 43 ? lane * 17 : w.lo === -28 ? 11 : -11
  return { x: w.x, z: z + offset }
}
function steer(b: Bike, x: number, z: number, limit: number) {
  const dx = x - b.p.x,
    dz = z - b.p.z
  const delta = Math.atan2(dz * b.d.x - dx * b.d.z, dx * b.d.x + dz * b.d.z)
  return (
    (Math.abs(delta) < 0.052 ? 0 : delta > 0 ? 8 : 4) |
    (b.speed > limit + 4 || (Math.abs(delta) > 1.2 && b.speed > 24) ? 2 : b.speed < limit ? 1 : 0)
  )
}
function pilot(g: Game, b: Bike, o: Hunt) {
  if (b.team && !o.armed[b.id]) {
    const aim = nextOpening(b)
    const warning = o.beams.find((l) => l.target === b.id && l.fire > g.tick)
    // Bots react a little early or late, better with skill.
    if (warning && warning.fire - g.tick < COMMIT + 2 + g.skill - ((warning.fire * 7 + b.id * 13) % 12)) {
      const turn = steer(b, Math.max(b.p.x + 12, aim.x), aim.z, 40) & 12
      if (b.speed > 16 && Math.abs(warning.tx - b.p.x) > 4) return turn | 2
    }
    const dist = Math.max(0, aim.x - b.p.x)
    const offset = Math.abs(aim.z - b.p.z)
    return steer(b, b.p.x + Math.max(10, Math.min(55, dist * 0.52)), aim.z, offset > 6 ? 32 : 41 + g.skill * 3)
  }
  if (b.team && b.p.y > 0) return steer(b, 268, 0, 39)
  const target = closestRival(g, b)
  if (!target) return 2
  const p = target.p,
    side = Math.sign(b.p.z) || 1
  // Circle around the platform ends to reach an opponent on the other side.
  if (p.y === 0 && p.z * side < 0 && Math.abs(b.p.z) >= EDGE) {
    const exit = b.p.x + p.x > 0 ? 283 : -291
    return steer(b, exit, Math.abs(exit - b.p.x) > 26 ? side * 55 : -side * 76, 44)
  }
  if (!b.team && !o.armed[target.id]) {
    const ahead = p.x + pSpeed(target) * 0.6
    if (Math.abs(b.p.z) < 46 && Math.abs(ahead - b.p.x) > 70) return steer(b, ahead, side * 86, 38)
    // Patrol beside the platform. Aiming at its centre line rams the wall.
    return steer(b, ahead, side * (EDGE + 14), Math.abs(b.p.z) > 58 ? 26 : 13)
  }
  return steer(b, p.x, p.z, b.team ? 51 : 28)
}
const pSpeed = (b: Bike) => b.d.x * b.speed
function eliminate(g: Game, victim: Bike, owner: number) {
  if (!victim.alive) return
  victim.alive = false
  victim.lives = victim.boost = victim.respawn = 0
  g.stats[victim.id].falls++
  if (owner >= 0) g.stats[owner].kos++
  g.crashes.push({ at: g.elapsed, victim: victim.id, owner })
}
// The beam follows its target, then commits. A runner who is braking,
// boosting or swerving at that moment leaves the predicted line.
const WINDUP = 43,
  COMMIT = 28
// Ticks between shots by match size, tuned over bot matches at every skill. A
// lone runner draws every shot, and four defenders cover every angle.
const RECHARGE: Record<number, number> = { 2: 360, 4: 165, 8: 200 }
function aimBeam(l: Beam, r: Bike, ticks: number) {
  l.tx = r.p.x + (pSpeed(r) * ticks) / 60
  l.ty = r.p.y + 1
  l.tz = r.p.z + (r.d.z * r.speed * ticks) / 60
}
function armWeapon(g: Game, b: Bike, o: Hunt) {
  const p = b.p
  if (g.tick < o.next[b.id]) return
  if (!b.team) {
    const r = closestRival(g, b, 0.57, 163)
    if (!r || screened(p.x, p.z, r.p.x, r.p.z, r.p.y === 0)) return
    // One lock per runner. Several at once could not be dodged.
    if (o.beams.some((l) => l.target === r.id && l.fire > g.tick)) return
    const beam = {
      by: b.id,
      target: r.id,
      x: p.x,
      y: p.y + 1.15,
      z: p.z,
      tx: 0,
      ty: 0,
      tz: 0,
      fire: g.tick + WINDUP,
    }
    aimBeam(beam, r, WINDUP)
    o.beams.push(beam)
    o.next[b.id] = g.tick + RECHARGE[g.bikes.length]
  } else if (o.armed[b.id]) {
    const r = closestRival(g, b, -0.25, 184)
    if (!r || screened(p.x, p.z, r.p.x, r.p.z, p.y === 0)) return
    o.shots.push({
      by: b.id,
      target: r.id,
      x: p.x,
      y: p.y + 1.4,
      z: p.z,
      dx: b.d.x,
      dy: 0,
      dz: b.d.z,
      t: g.tick,
    })
    o.next[b.id] = g.tick + 41
  }
}
function resolveWeapons(g: Game, o: Hunt) {
  // Collect same-tick hits before applying them so mutual KOs draw.
  const hits = new Map<number, number>()
  o.beams = o.beams.filter((l) => {
    const shooter = g.bikes[l.by]
    if (g.tick <= l.fire) {
      if (!shooter.alive) return false
      l.x = shooter.p.x
      l.z = shooter.p.z
      const left = l.fire - g.tick,
        r = g.bikes[l.target]
      if (r.alive && left >= COMMIT) aimBeam(l, r, left)
    }
    if (g.tick === l.fire) {
      const r = g.bikes[l.target]
      if (
        r.alive &&
        !screened(l.x, l.z, r.p.x, r.p.z, r.p.y === 0) &&
        Math.hypot(r.p.x - l.tx, r.p.z - l.tz, r.p.y + 1 - l.ty) < 2.55
      )
        hits.set(r.id, l.by)
    }
    return g.tick < l.fire + 11
  })
  o.shots = o.shots.filter((s) => {
    const r = g.bikes[s.target]
    if (!r.alive || g.tick - s.t > 164) return false
    const dx = r.p.x - s.x,
      dy = r.p.y + 1 - s.y,
      dz = r.p.z - s.z
    const dist = Math.hypot(dx, dy, dz)
    if (dist < 2.6) {
      hits.set(r.id, s.by)
      return false
    }
    // Bank into the lock. Tighten the steering radius as the blade arrives.
    const k = dist < 14 ? 0.8 : dist < 34 ? 0.46 : 0.22
    s.dx += (dx / dist - s.dx) * k
    s.dy += (dy / dist - s.dy) * k
    s.dz += (dz / dist - s.dz) * k
    const step = BLADE_SPEED / Math.max(0.01, Math.hypot(s.dx, s.dy, s.dz))
    const x = s.x + s.dx * step,
      z = s.z + s.dz * step
    if (
      screened(s.x, s.z, x, z, false) ||
      (s.y < DECK && x > START_X - 10 && x < BLADE_FINISH && Math.abs(z) < EDGE)
    )
      return false
    s.x = x
    s.z = z
    s.y += s.dy * step
    return true
  })
  for (const [victim, owner] of hits) eliminate(g, g.bikes[victim], owner)
}
export function bladeStep(g: Game, o: Hunt) {
  for (const b of g.bikes) {
    if (!b.alive) continue
    if (b.bot && (g.tick === 1 || g.tick % 3 === b.id % 3)) b.keys = pilot(g, b, o)
    bladeMove(b, b.keys, o)
    const stats = g.stats[b.id]
    stats.top = Math.max(stats.top, Math.round(b.speed * 3.6))
    if (b.team && !o.armed[b.id]) {
      if (bladeBlocked(b.p.x, b.p.z)) {
        eliminate(g, b, -2)
        continue
      }
      if (b.p.x >= BLADE_FINISH && b.old.x < BLADE_FINISH) {
        o.armed[b.id] = true
        o.next[b.id] = g.tick
      }
    }
  }
  for (const b of g.bikes) {
    while (b.trail.length && g.tick - b.trail[0].t >= 64) b.trail.shift()
    if (!b.alive) continue
    for (const r of g.bikes) if (r.id > b.id && r.alive) bounce(b, r)
    if (g.tick % 2 === 0 && b.speed > 1)
      b.trail.push({ t: g.tick, p: b.p.clone().addScaledVector(b.d, -1.15), n: b.n.clone() })
    armWeapon(g, b, o)
  }
  resolveWeapons(g, o)
  for (let t = 0; t < 2; t++) g.score[t] = g.bikes.filter((b) => b.team === t && b.alive).length
  if (g.score.includes(0)) finish(g, g.score[0] ? 0 : g.score[1] ? 1 : -1)
  else if (g.tick >= BLADE_TIME) finish(g, 0)
}
