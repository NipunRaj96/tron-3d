import { accelerate, quirk, skid, MAX_SPEED, type Bike, type Game } from './sim.ts'
import { checkpoints, type DeathRace } from './death.ts'

export type ParkourId = 'skyrail' | 'magma'
export function isParkour(id: string): id is ParkourId {
  return id === 'skyrail' || id === 'magma'
}

const sky = [
  'Climb',
  'High / Low bridge',
  'Needle eye',
  'Throttle • Jump',
  'Switchbacks',
  'Cloud ridge',
  'Throttle • Jump',
  'Finish',
]
const lava = [
  'Crushers',
  'Throttle • Jump',
  'Slalom',
  'Throttle • Jump',
  'Twin vents',
  'Causeway',
  'Throttle • Jump',
  'Finish',
]
export const parkourSections = (id: string) => (id === 'skyrail' ? sky : lava)

// Launch and landing X. Flat run-outs are long enough for a boosted landing.
const skyJumps = [
  [662, 695],
  [1458, 1496],
]
const lavaJumps = [
  [251, 284],
  [668, 705],
  [1450, 1488],
]
export const parkourJumps = (id: string) => (id === 'skyrail' ? skyJumps : lavaJumps)
export const parkourGap = (x: number, _z: number, id: string) =>
  parkourJumps(id).some(([lip, land]) => x > lip && x < land)

const needles = [
  { x: 525, z: 0, r: 6, travel: 0 },
  { x: 1185, z: 15, r: 6, travel: 0 },
  { x: 1265, z: -5, r: 6, travel: 0 },
  { x: 1554, z: 0, r: 5, travel: 0 },
]
const crushers = [
  { x: 90, z: 0, r: 6, travel: 6 },
  { x: 357, z: -11, r: 9, travel: 5 },
  { x: 428, z: 12, r: 9, travel: 5 },
  { x: 522, z: 0, r: 6, travel: 7 },
  // One press on the inner shoulder of each branch. The outside always stays open.
  { x: 875, z: -24.5, r: 5, travel: 4 },
  { x: 875, z: 24.5, r: 5, travel: 4 },
  { x: 1010, z: -17, r: 6, travel: 4 },
  { x: 1010, z: 17, r: 6, travel: 4 },
  { x: 1557, z: 0, r: 5, travel: 7 },
]
export const parkourObstacles = (id: string) => (id === 'skyrail' ? needles : crushers)
export const parkourObstacleZ = (p: (typeof needles)[number], tick: number) =>
  p.z + p.travel * Math.sin(tick * 0.032 + p.x)

const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
function hill(x: number, start: number, end: number) {
  if (x <= start || x >= end) return 0
  const s = Math.sin((Math.PI * (x - start)) / (end - start))
  return s * s
}
function center(x: number, id: string) {
  if (id === 'skyrail') return -39 * hill(x, 770, 930) + 39 * hill(x, 930, 1090) + 23 * hill(x, 1090, 1350)
  return 8 * hill(x, 297, 397) - 8 * hill(x, 397, 485) - 36 * hill(x, 1090, 1270) + 12 * hill(x, 1270, 1350)
}
function split(x: number, id: string) {
  return id === 'skyrail' ? 43 * hill(x, 165, 460) : 32 * hill(x, 780, 1080)
}
function width(x: number, id: string) {
  return id === 'skyrail'
    ? 23 - 6 * hill(x, 165, 460) - 10 * hill(x, 770, 1090) - 6 * hill(x, 1350, 1540)
    : 25 - 9 * hill(x, 780, 1080) - 16 * hill(x, 1090, 1350)
}
export function parkourBounds(x: number, side: number, id: string): [number, number] {
  const inner = center(x, id) + side * split(x, id)
  return side < 0 ? [inner - width(x, id), inner] : [inner, inner + width(x, id)]
}
export function parkourLevel(x: number, z: number, id: string) {
  for (const [lip] of parkourJumps(id)) if (x > lip - 32 && x <= lip) return 5 * ((x - lip + 32) / 32) ** 2
  if (id === 'skyrail')
    return (
      9 * hill(x, 0, 155) +
      (z < 0 ? 30 : -13) * hill(x, 165, 460) +
      15 * hill(x, 770, 1090) -
      12 * hill(x, 1090, 1350)
    )
  return -9 * hill(x, 322, 474) + (z < 0 ? -9 : 23) * hill(x, 780, 1080) + 18 * hill(x, 1090, 1350)
}

export function parkourStart(b: Bike, count: number, o: DeathRace, id: string) {
  const n = o.passed[b.id],
    x = checkpoints[n]
  const slot = (((b.id % 2) ^ Number(o.flip)) * count) / 2 + Math.floor(b.id / 2)
  const lane = slot - (count - 1) / 2
  // After a crash, restart on a branch's own line and face along it. Straight
  // ahead from a fork is a drop.
  const side = lane < 0 ? -1 : 1
  const spread = (Math.abs(lane) - (count / 2 - 1) / 2 - 0.5) * 0.9
  const z = n ? line(x, id, side, spread) : center(x, id) + lane * 5
  b.p.set(x, parkourLevel(x, z, id), z)
  b.old.copy(b.p)
  b.d.set(1, 0, 0)
  if (n) b.d.z = (line(x + 45, id, side, spread) - z) / 45
  b.d.normalize()
}

export function parkourBlocked(b: Bike, tick: number, id: string) {
  const { x, y, z } = b.p
  if (b.air) return y < 0 && (parkourGap(x, z, id) || parkourGap(b.old.x, b.old.z, id))
  const c = center(x, id),
    offset = split(x, id),
    dist = Math.abs(z - c)
  if (dist > width(x, id) + offset || dist < offset) return true
  // A fast bike cannot switch decks as the road starts to separate.
  if (offset > 0 && split(b.old.x, id) > 0 && b.old.z * z < 0) return true
  for (const p of parkourObstacles(id))
    if (
      Math.abs(x - p.x) < p.r + 1 &&
      (x - p.x) ** 2 + (z - parkourObstacleZ(p, tick)) ** 2 < (p.r + 0.58) ** 2
    )
      return true
  return false
}
export function parkourMove(b: Bike, keys: number, id: string) {
  b.old.copy(b.p)
  const steer = Number(!!(keys & 8)) - Number(!!(keys & 4))
  b.turn += (steer - b.turn) * (steer ? 0.225 : 0.165)
  if (b.cooldown) b.cooldown--
  if (b.boost) b.boost--
  if (b.impact) b.impact--
  if (keys & 16 && !(keys & 2) && !b.cooldown) {
    b.boost = 48
    b.cooldown = 348
    if (b.air) b.v.x += 7
  }
  if (b.air) {
    b.push.set(0, 0, 0)
    b.v.z = clamp(b.v.z + b.turn * 0.35, -22, 22)
    b.v.y -= 32 / 60
    b.v.clampLength(0, MAX_SPEED)
    b.p.addScaledVector(b.v, 1 / 60)
    b.d.set(b.v.x, b.v.y * 0.55, b.v.z).normalize()
    b.n.set(-b.d.y, b.d.x, 0).normalize()
    if (b.p.y <= 0 && !parkourGap(b.old.x, b.old.z, id) && !parkourGap(b.p.x, b.p.z, id)) {
      b.p.y = parkourLevel(b.p.x, b.p.z, id)
      b.air = false
      b.impact = 9
      b.speed = Math.hypot(b.v.x, b.v.z) * 0.94
      b.d.y = 0
      b.d.normalize()
      b.n.set(0, 1, 0)
    }
    return
  }
  const { x, z } = b.p
  const pushed = skid(b)
  const turn = accelerate(b, keys)
  if (!b.speed && !pushed) return
  const yaw = clamp(Math.atan2(b.d.z, b.d.x) + turn / 60, -1.2, 1.2)
  const heading = clamp(yaw - b.slip, -1.32, 1.32)
  const slope = (parkourLevel(x, z, id) - parkourLevel(x - 0.05, z, id)) / 0.05
  const distance = b.speed / 60 / Math.hypot(1, slope * Math.cos(heading))
  b.p.x += distance * Math.cos(heading)
  b.p.z += distance * Math.sin(heading)
  for (const [lip] of parkourJumps(id)) {
    if (x <= lip && b.p.x > lip) {
      b.p.y = 5
      b.air = true
      b.v.set(b.speed * Math.cos(heading), 10, b.speed * Math.sin(heading)).clampLength(0, MAX_SPEED)
      return
    }
  }
  b.p.y = parkourLevel(b.p.x, b.p.z, id)
  b.n.set(-slope, 1, 0).normalize()
  b.d.set(Math.cos(yaw), slope * Math.cos(yaw), Math.sin(yaw)).normalize()
}

function line(x: number, id: string, side: number, slot: number) {
  const c = center(x, id),
    fork = split(x, id),
    w = width(x, id)
  if (fork) {
    // On Magma Run a press covers the inside of each branch. Keep to the outside.
    const press = id === 'magma' ? hill(x, 790, 1070) ** 0.4 : 0
    return c + side * (fork + w * (0.5 + 0.27 * press + slot * (0.16 - 0.1 * press)))
  }
  const base = c + side * w * (0.5 + slot * 0.16)
  if (id === 'skyrail' && x > 460 && x < 570) return base + side * hill(x, 460, 570) * (2.5 - slot * 0.65)
  if (id === 'magma') {
    // Pass the two staggered pistons on alternating sides.
    const weave = hill(x, 300, 410) - hill(x, 375, 481)
    if (weave) return base + (c + Math.sign(weave) * 5 + slot * 3 + side * 4 - base) * Math.abs(weave)
  } else {
    const eye = hill(x, 1100, 1270)
    if (eye) return base + eye * (c + side * 13 + slot * 2 - base)
  }
  return base
}
// Steer clear of where a moving obstacle will be on arrival.
function dodge(target: number, b: Bike, id: string, tick: number) {
  const x = b.p.x
  const next = parkourObstacles(id)
    .filter((p) => p.x + p.r > x && p.x - x < 60)
    .sort((p, q) => p.x - q.x || Math.abs(p.z - target) - Math.abs(q.z - target))[0]
  if (!next) return target
  const z = parkourObstacleZ(next, tick + ((next.x - x) * 60) / Math.max(20, b.speed)),
    clear = next.r + 3
  return Math.abs(target - z) < clear ? z + (target < z ? -clear : clear) : target
}
export function parkourAim(b: Bike, x: number, id: string, tick: number) {
  const side = b.p.z < center(b.p.x, id) ? -1 : 1
  return dodge(line(x, id, side, 0), b, id, tick)
}

export function parkourInput(b: Bike, g: Game) {
  const id = g.mapId,
    x = b.p.x
  const flip = g.objective?.kind === 'parkour' && g.objective.flip
  const side = b.team ^ Number(flip) ? 1 : -1
  const slot = (Math.floor(b.id / 2) - (g.bikes.length / 2 - 1) / 2) * side
  const look = 16 + b.speed * 0.15
  const nerve = quirk(g, b.id) - 0.5
  const target = dodge(line(x + look, id, side, slot + nerve * 0.6), b, id, g.tick)
  if (b.air) {
    const delta = target - b.p.z - b.v.z * 0.38
    return Math.abs(delta) < 1 ? 0 : delta > 0 ? 8 : 4
  }
  const diff = Math.atan2(target - b.p.z, look) - Math.atan2(b.d.z, b.d.x) - b.turn * 0.105
  const steer = Math.abs(diff) < [0.17, 0.09, 0.055][g.skill] ? 0 : diff > 0 ? 8 : 4
  const launch = parkourJumps(id).some(([lip]) => lip - x >= 0 && lip - x < 94)
  const turns = (x > 720 && x < 1330) || (id === 'magma' && x > 282 && x < 485)
  const goal = launch ? 57 : turns ? 32 + g.skill * 4 : 43 + g.skill * 5 + nerve * 3
  const boost = g.skill > 0 && !b.cooldown && Math.abs(diff) < 0.08 && ((launch && g.skill === 2) || x > 1535)
  return steer | (boost ? 16 : 0) | (b.speed > goal + 6 ? 2 : b.speed < goal ? 1 : 0)
}
