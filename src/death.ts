import { accelerate, quirk, skid, MAX_SPEED, type Bike, type Game } from './sim.ts'
import { finish } from './objectives.ts'
export type DeathRace = ({ kind: 'death' } | { kind: 'parkour' }) & {
  passed: number[]
  flip: boolean
  plan: number
}
export const checkpoints = [0, 155, 475, 570, 770, 1090, 1350, 1600]
export const finishX = 1600
export const gates = [625, 720]
export const pillars = [
  { x: 1160, z: -13, r: 8 },
  { x: 1205, z: 15, r: 10 },
  { x: 1245, z: -24, r: 9 },
  { x: 1290, z: 10, r: 7 },
]
export const jumpX = 910,
  landingX = 940
export const deathSections = [
  'Speed tunnel',
  'Wall ride / Low road',
  'Crossing',
  'Moving gates',
  'Jump / Bypass',
  'Combat arena',
  'Final sprint',
  'Finish',
]
export function deathStart(b: Bike, count: number, o: DeathRace) {
  const n = o.passed[b.id],
    x = checkpoints[n]
  // Keep teams abreast. Draw which colour gets the inside berth at match creation.
  const slot = (((b.id % 2) ^ Number(o.flip)) * count) / 2 + Math.floor(b.id / 2)
  b.p.set(x, 0, (slot - (count - 1) / 2) * (n ? 3 : 5))
  b.old.copy(b.p)
  b.d.set(1, 0, 0)
}
// A pair of contiguous half-roads pulls apart and rejoins twice. The procedural
// mesh, chase camera, bots, map and server all sample these same surfaces.
const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
function arc(x: number, a: number, b: number) {
  if (x <= a || x >= b) return 0
  return Math.sin((Math.PI * (x - a)) / (b - a)) ** 2
}
export const sideOf = (z: number) => (z < 0 ? -1 : 1)
export function bounds(x: number, s: number): [number, number] {
  const split = arc(x, 155, 475),
    fork = arc(x, 770, 1090)
  const offset = s < 0 ? 15 * split + 8 * fork : 54 * split + 77 * fork
  const width = 26 + 31 * arc(x, 1090, 1350) - 7 * arc(x, 1350, 1570)
  return s < 0 ? [-width - offset, -offset] : [offset, width + offset]
}
export function level(x: number, z: number) {
  if (x > 155 && x < 475) {
    const a = arc(x, 155, 475)
    if (z >= 0) return -6 * a
    const edge = Math.max(0, -z - 15 * a - 4)
    return a * (0.045 * edge * edge + 1)
  }
  return z < 0 && x > 882 && x <= jumpX ? 5 * ((x - 882) / 28) ** 2 : 0
}
export function gateCenter(i: number, tick: number) {
  return (i ? -1 : 1) * 12 * Math.sin(tick * 0.021 + i * 1.46)
}
export const gateHalf = 9.6
export function rampGap(x: number, z: number) {
  return x > jumpX && x < landingX && z < 0
}
export function deathBlocked(b: Bike, tick: number) {
  const { x, y, z } = b.p
  if (b.air && x > jumpX) {
    const [low, high] = bounds(x, -1)
    if ((y < 0 && b.old.x < landingX) || (x >= landingX && (z < low || z > high))) return true
  }
  for (let i = 0; i < gates.length; i++)
    if (Math.abs(x - gates[i]) <= 1.25 && Math.abs(z - gateCenter(i, tick)) > gateHalf - 0.62) return true
  for (const p of pillars) if ((x - p.x) ** 2 + (z - p.z) ** 2 < (p.r + 0.56) ** 2) return true
  return false
}
export function deathMove(b: Bike, keys: number) {
  b.old.copy(b.p)
  const steer = Number(!!(keys & 8)) - Number(!!(keys & 4))
  const brake = !!(keys & 2)
  b.turn += (steer - b.turn) * (steer ? 0.225 : 0.165)
  if (b.cooldown) b.cooldown--
  if (b.boost) b.boost--
  if (b.impact) b.impact--
  if (keys & 16 && !brake && !b.cooldown) {
    b.boost = 48
    b.cooldown = 348
    if (b.air) b.v.x += 7
  }
  if (b.air) {
    b.push.set(0, 0, 0)
    b.v.z = clamp(b.v.z + b.turn * 0.29, -15, 15)
    b.v.y -= (brake ? 26 : 31) / 60
    b.v.clampLength(0, MAX_SPEED)
    b.p.addScaledVector(b.v, 1 / 60)
    b.d.set(b.v.x, b.v.y * 0.55, b.v.z).normalize()
    b.n.set(-b.d.y, b.d.x, 0).normalize()
    if (b.p.x >= landingX && b.p.y <= 0 && b.old.x >= landingX) {
      b.p.y = 0
      b.air = false
      b.impact = 9
      b.speed = clamp(b.v.x * 0.94, 0, MAX_SPEED)
      b.d.y = 0
      b.d.normalize()
      b.n.set(0, 1, 0)
    }
    return
  }
  const x = b.p.x,
    z = b.p.z
  const pushed = skid(b)
  const wall = x > 155 && x < 475 && z < 0 && b.p.y > 2
  const bonus = wall ? 5 : x > 20 && x < 138 ? 4 : x > 180 && x < 440 && z > 0 ? 3 : 0
  const turn = accelerate(b, keys, bonus)
  const speed = b.speed
  if (!speed && !pushed) return
  const yaw = clamp(Math.atan2(b.d.z, b.d.x) + turn / 60, -1.18, 1.18)
  const distance = speed / 60
  // Bank height is perpendicular to the main racing line. Limit movement
  // on the steep face by the actual arc length traversed.
  let dx = Math.cos(yaw - b.slip) * distance,
    dz = Math.sin(yaw - b.slip) * distance
  const dy = level(x <= jumpX ? Math.min(x + dx, jumpX) : x + dx, z + dz) - b.p.y
  const factor = distance / (Math.hypot(distance, dy) || 1)
  dx *= factor
  dz *= factor
  b.p.x += dx
  b.p.z += dz
  const onFork = (x >= 155 && x < 475) || (x >= 770 && x < 1090)
  const side = sideOf(onFork ? z : b.p.z)
  let heading = yaw
  const [lo, hi] = bounds(b.p.x, side)
  if (b.p.z < lo || b.p.z > hi) {
    const hitLow = b.p.z < lo
    b.p.z = clamp(b.p.z, lo, hi)
    const next = bounds(b.p.x + 1, side)
    const tangent = Math.atan(next[hitLow ? 0 : 1] - (hitLow ? lo : hi))
    heading = tangent + (hitLow ? 0.11 : -0.11)
    if (!b.impact) {
      b.speed *= 0.78
      b.impact = 9
    }
    b.turn *= 0.34
  }
  if (x <= jumpX && b.p.x > jumpX && b.p.z < 0) {
    b.p.y = 5
    b.air = true
    b.v.set(Math.cos(heading) * speed, 9.8, Math.sin(heading) * speed).clampLength(0, MAX_SPEED)
    return
  }
  b.p.y = level(b.p.x, b.p.z)
  const slopeX = (level(Math.min(b.p.x + 0.01, b.p.x <= jumpX ? jumpX : Infinity), b.p.z) - b.p.y) * 100
  const slopeZ = (level(b.p.x, b.p.z + 0.01) - b.p.y) * 100
  b.n.set(-slopeX, 1, -slopeZ).normalize()
  const fx = Math.cos(heading),
    fz = Math.sin(heading)
  b.d.set(fx, slopeX * fx + slopeZ * fz, fz).normalize()
}
export function deathInput(b: Bike, g: Game) {
  const x = b.p.x,
    z = b.p.z
  if (b.air) {
    const bank = bounds(x + 12, -1)
    const projected = z + b.v.z * 0.34
    return projected < bank[0] + 3 ? 8 : projected > bank[1] - 3 ? 4 : 0
  }
  const look = 18 + g.skill * 2,
    ahead = x + look
  const split = x < 475 && ahead >= 155,
    fork = x < 1090 && ahead >= 770
  const plan = g.objective?.kind === 'death' ? g.objective.plan : 0
  const flip = g.objective?.kind === 'death' && g.objective.flip
  const berth = b.team ^ Number(flip) ? 1 : -1
  const side = sideOf(z)
  const slot = b.id >> 1
  // Preserve launch order into the first fork. At the
  // crossing only the attacking line cuts across the opposing stream.
  const weave = (slot + plan) % 2 === 1
  const road = berth
  const order = berth > 0 ? slot : g.bikes.length / 2 - 1 - slot
  let target = clamp(z, -16, 16)
  if (x >= 70 && x < 155) {
    target = berth * (5 + order * 4.6)
  } else if (split || fork) {
    const lane = bounds(ahead, side)
    target = (lane[0] + lane[1]) / 2 + side * (order - (g.bikes.length / 2 - 1) / 2) * 4.3
    if (split && side < 0) target -= 2
  } else if (x >= 475 && x < 549) {
    // Challenge the opposite lane on the common apron.
    const attack = (slot + plan) % 3 === 0
    target = attack ? -road * 13 : side * (6 + order * 4.5)
  } else if (x >= 549 && x < 724) {
    const i = x < 628 ? 0 : 1
    target =
      gateCenter(i, g.tick + (Math.max(0, gates[i] - x) * 60) / Math.max(25, b.speed)) +
      (slot - (g.bikes.length / 2 - 1) / 2) * 3.5
  } else if (x >= 724 && x < 770) {
    target = (weave ? 1 : -1) * (6 + slot * 3.4)
  } else if (x >= 1090 && x < 1350) {
    target = side * (19 + 19 * arc(ahead, 1090, 1350) + slot * 3.5)
  } else if (x >= 1350) target = clamp(z, -11, 11)
  // A small heading deadband prevents constant steering reversals. Slower
  // reactions turn further before the next look, so they need a wider one.
  const diff = Math.atan2(target - z, look) - Math.atan2(b.d.z, b.d.x) - b.turn * 0.075
  const turn = Math.abs(diff) < [0.17, 0.09, 0.044][g.skill] ? 0 : diff > 0 ? 8 : 4
  const boost =
    !b.cooldown &&
    g.skill > 0 &&
    Math.abs(diff) < 0.12 &&
    ((x > 32 && x < 60) || (x > 340 && x < 397) || (x > 858 && x < 910 && side < 0) || x > 1350)
  const cruise =
    (x > 480 && x < 840 ? 35 : x >= 1350 ? 62 : 45) +
    g.skill * 4 -
    (x < 530 ? order * 1.25 : 0) +
    (quirk(g, b.id) - 0.5) * 4
  return turn | (boost && b.speed < 48 ? 16 : 0) | (b.speed < cruise ? 1 : 0)
}
export function deathStep(g: Game, o: DeathRace) {
  let winner = -1
  for (const b of g.bikes) {
    if (!b.alive) continue
    const n = o.passed[b.id]
    const mark = checkpoints[n + 1]
    if (mark === undefined || b.old.x >= mark || b.p.x < mark) continue
    o.passed[b.id]++
    g.score[b.team] = Math.max(g.score[b.team], n + 1)
    if (mark === finishX) {
      if (winner === -1) winner = b.team
      else if (winner !== b.team) winner = -2
    }
  }
  if (winner !== -1) finish(g, Math.max(-1, winner))
}
