import { gpSkill, gpStep } from './gp.ts'
import { bladeStep, bladeState, ROUNDS } from './blade.ts'
import { parkourMove, parkourBlocked, parkourInput } from './parkour.ts'
import { deathInput, deathMove, deathBlocked, deathStep } from './death.ts'
import { chooseCrossing, launchPad, postRisks, strikesPost } from './arena.ts'
import { matchMap, type MapId } from './maps.ts'
import {
  type Objective,
  type Format,
  objectives,
  grid,
  flagAim,
  flagStep,
  blocked,
  rail,
  circuitAim,
  CIRCUIT_TRAIL_START,
  ROAD_TRAIL_START,
  raceStep,
} from './objectives.ts'
import { type Dome, lineUp, location, sumoStep, validTeams } from './sumo.ts'
import { Vector3 as V, Quaternion } from 'three'

export const FLOOR = 165,
  BANK = 50,
  RIM = FLOOR + BANK,
  SPAWN = 138,
  DT = 1 / 60,
  MAX_SPEED = 250 / 3.6,
  LIFE = 240,
  RESPAWN = 180,
  PHASE = 60,
  PARK_LIMIT = 480,
  PIT = 55,
  LIP = 109,
  DROP = 14,
  HEIGHT = 1.52
const up = new V(0, 1, 0)
export const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n))
export const Key = { gas: 1, brake: 2, left: 4, right: 8, boost: 16, fire: 32 }

// A wide ramp along X and steeper cutbacks along Z share a single smooth profile.
// Both the mesh and contact solver sample this function.
export function basin(r: number) {
  const t = clamp((r - PIT) / (LIP - PIT))
  return DROP * (t * t * (3 - 2 * t) - 1)
}
export const ASPECT = 1.37
export function surface(p: V, n: V) {
  const r = Math.hypot(p.x, p.z)
  if (r <= FLOOR) {
    const u = Math.hypot(p.x, p.z * ASPECT)
    const t = clamp((u - PIT) / (LIP - PIT))
    const slope = (6 * DROP * t * (1 - t)) / ((LIP - PIT) * (u || 1))
    n.set(-slope * p.x, 1, -slope * p.z * ASPECT * ASPECT).normalize()
    return (p.y - basin(u)) * n.y
  }
  const a = Math.atan2(r - FLOOR, Math.max(0, BANK - p.y))
  n.set((-p.x / r) * Math.sin(a), Math.cos(a), (-p.z / r) * Math.sin(a))
  return BANK - Math.hypot(r - FLOOR, Math.max(0, BANK - p.y))
}
export interface Point {
  p: V
  n: V
  t: number
}
export class Bike {
  id: number
  team: number
  p = new V()
  n = up.clone()
  d = new V(1, 0, 0)
  v = new V()
  // Skid velocity from a collision, on top of the rolling speed.
  push = new V()
  // Last trail tick laid before a shove backwards. That stretch is underneath
  // the bike and must not count as riding into its own ribbon.
  rolled = -LIFE
  // Ticks spent parked in trail combat.
  idle = 0
  old = new V()
  speed = 0
  brakeHeld = false
  turn = 0
  slip = 0
  boost = 0
  cooldown = 0
  impact = 0
  air = false
  pitch = 0
  alive = true
  lives = 1
  respawn = 0
  phase = 0
  grace = 0
  trail: Point[] = []
  keys = 0
  bot = false
  pusher = -1
  pushedAt = -Infinity
  constructor(id: number, count: number) {
    this.id = id
    this.team = id % 2
    const side = this.team ? -1 : 1
    // Start teams on broad lanes. Free Ride faces a nearby bank for practice.
    const lane = Math.floor(id / 2) - (count / 2 - 1) / 2
    this.p.set(count === 1 ? FLOOR - 48 : -SPAWN * side, 0, count === 1 ? 16 : side * (14 + lane * 48))
    this.d.x = side
    this.old.copy(this.p)
  }
}

const normal = new V(),
  right = new V(),
  q = new Quaternion(),
  inward = new V()
// Keep the 48-tick boost window, but build and release thrust progressively.
// The HUD, prediction and the server all use the same surface speed.
export function thrust(ticks: number) {
  const x = clamp(Math.min(49 - ticks, ticks) / 6)
  return x * x * (3 - 2 * x)
}
export function rideSpeed(b: Bike, _sumo = false) {
  return Math.min(MAX_SPEED, b.air ? b.v.length() : b.speed)
}
// A slip angle is the difference between chassis and rolling headings.
// Build sideways momentum while trail braking. Catch the rear sooner when
// the rider turns into the slide, then restore traction as speed falls.
export function slide(b: Bike, brake: boolean, steer: number, speed: number) {
  const drift = brake && !!steer ? clamp((speed - 12) / 18) : 0
  const grip = clamp(speed / 30) * (0.06 + thrust(b.boost) * 0.045)
  const target = b.turn * (grip + drift * 0.51)
  const counter = steer * b.slip < 0
  b.slip += clamp(
    (target - b.slip) * (counter ? 0.25 : drift || Math.abs(b.slip) > 0.1 ? 0.115 : 0.225),
    -0.055,
    0.055,
  )
  if (speed < 1) b.slip = 0
}
export function yawRate(speed: number, power: number, braking: number) {
  // Fade steering out towards a stall. A bike has to roll to turn, so it must
  // never pivot on the spot.
  return clamp(speed / 12) * (3.67 - 0.039 * speed) * (1 - 0.17 * power + 0.37 * braking)
}
// Integrate actual path speed. Boost adds torque, so releasing it does
// not discard momentum. Brakes override throttle and cut the boost.
export function accelerate(b: Bike, keys: number, bonus = 0) {
  const brake = !!(keys & Key.brake)
  if (brake) b.boost = 0
  const power = thrust(b.boost)
  const driving = !!(keys & Key.gas) || power > 0
  const slope = b.d.y * 10
  const load = b.turn * b.turn * clamp((b.speed - 12) / 24)
  const acceleration = brake
    ? -43 + 19 * load - slope
    : driving
      ? 27 + bonus - 0.14 * b.speed + 36 * power - slope - load * 29
      : -9 - b.speed * 0.09 - Math.max(-5, slope)
  b.speed = clamp(b.speed + acceleration * DT, 0, MAX_SPEED)
  slide(b, brake, Number(!!(keys & Key.right)) - Number(!!(keys & Key.left)), b.speed)
  return b.turn * yawRate(b.speed, power, Number(brake))
}
export function moveFlat(b: Bike, keys: number) {
  b.old.copy(b.p)
  const steer = Number(!!(keys & 8)) - Number(!!(keys & 4))
  // Countersteering bites quickly. Relax the bars progressively when released.
  b.turn += (steer - b.turn) * (steer ? 0.235 : 0.168)
  if (b.cooldown > 0) b.cooldown--
  if (b.boost > 0) b.boost--
  if (b.impact > 0) b.impact--
  if (keys & 16 && !(keys & 2) && !b.cooldown) {
    b.boost = 48
    b.cooldown = 348
    if (b.air) b.v.addScaledVector(b.d, 8)
  }
  const gas = !!(keys & 1),
    brake = !!(keys & 2)
  if (b.air) {
    b.slip = 0
    b.push.set(0, 0, 0)
    b.v.applyAxisAngle(up, -b.turn * DT * 1.32)
    // Pitch trims the flight arc. Carry horizontal speed through a dive, trade it
    // for a little extra clearance with the nose up.
    const trim = clamp(b.pitch / 0.72, -1, 1)
    b.v.y -= (31 - 4.8 * trim) * DT
    const drag = 1 - DT * 0.062 * trim
    b.v.x *= drag
    b.v.z *= drag
    b.v.clampLength(0, MAX_SPEED)
    b.p.addScaledVector(b.v, DT)
    const dist = surface(b.p, normal)
    // Gravity acts on the trajectory. Nose attitude levels out independently on final approach.
    b.d.copy(b.v).normalize()
    if (b.v.y < 0) {
      const settle = clamp(1 - dist / 16)
      const slope = Math.hypot(b.v.x, b.v.z)
      if (slope > 1e-4) {
        b.d.set(b.v.x, Math.max(-slope * 0.79, b.v.y), b.v.z).normalize()
        inward.copy(b.d).projectOnPlane(normal).normalize()
        if (b.v.dot(normal) < 0 && inward.lengthSq() > 0) b.d.lerp(inward, settle * settle).normalize()
      }
    }
    right.crossVectors(b.d, up).normalize()
    b.n.crossVectors(right, b.d).normalize()
    b.pitch = clamp(b.pitch + ((brake ? 1 : 0) - (gas ? 1 : 0)) * DT * 1.35, -0.72, 0.72)
    if (b.v.y < 0 && dist < 9) b.pitch *= 0.82
    if (dist <= 0) {
      b.air = false
      b.pitch = 0
      b.p.addScaledVector(normal, -dist)
      b.n.copy(normal)
      b.d.projectOnPlane(b.n).normalize()
      // Suspension absorbs normal velocity. A shallow touchdown carries
      // speed, a steeper one settles harder and sheds more energy.
      const hit = Math.max(0, -b.v.dot(normal))
      const along = b.v.projectOnPlane(normal).length()
      b.speed = clamp(along * (1 - clamp(hit / 230, 0, 0.15)), 0, MAX_SPEED)
      b.impact = Math.round(3 + clamp(hit / 32) * 7)
    }
    return
  }
  const pushed = skid(b)
  const yaw = accelerate(b, keys)
  // Tyres cannot hold a stopped bike on the steep bank. Let it roll back down.
  if (b.n.y < 0.8) b.speed = Math.max(3, b.speed + (gas ? 0 : Math.max(0, -b.d.y) * 12 * DT))
  if (!b.speed && !pushed) return
  b.d.applyAxisAngle(b.n, -yaw * DT)
  if (b.n.y < 0.9999) {
    // At low speed the bike loses its wall hold and carves back down.
    const slip = clamp((22 - b.speed) / 12)
    b.d.y -= DT * (0.32 + 2.6 * slip) * (1 - b.n.y)
    b.d.projectOnPlane(b.n).normalize()
    if (b.p.y > 6 && b.d.y > 0.1 && slip > 0.68) b.d.applyAxisAngle(b.n, (b.turn > 0 ? -1 : 1) * 2.35 * DT)
  }
  const distance = rideSpeed(b) * DT
  right.crossVectors(b.d, b.n)
  b.p.addScaledVector(b.d, Math.cos(b.slip) * distance).addScaledVector(right, -Math.sin(b.slip) * distance)
  return true
}
export function move(b: Bike, keys: number, circuit = false, mapId: MapId = 'helix') {
  if (!moveFlat(b, keys)) return
  if (circuit) {
    rail(b)
    return
  }
  const dist = surface(b.p, normal)
  b.p.addScaledVector(normal, -dist)
  b.d.applyQuaternion(q.setFromUnitVectors(b.n, normal)).normalize()
  b.n.copy(normal)
  if (mapId !== 'helix' && launchPad(b, mapId, b.speed)) {
    b.v.clampLength(0, MAX_SPEED)
    return
  }
  // Clear the lip only on a fast boosted uphill line. Tangential sweeps stay planted.
  if (b.boost && b.p.y > -6 && b.p.y < -2.5 && b.d.y > 0.3 && b.speed >= 29) {
    b.air = true
    b.v.copy(b.d).multiplyScalar(b.speed)
    b.v.y = Math.sqrt(62 * (3.7 - b.p.y))
    b.v.clampLength(0, MAX_SPEED)
    return
  }
  // Tangential riders can hold a high line. Only a deliberate uphill approach launches.
  if ((b.p.y > BANK * 0.83 || (b.p.y > BANK * 0.38 && b.boost > 0)) && b.d.y > 0.34 && b.speed >= 17) {
    b.air = true
    inward.set(-b.p.x, 0, -b.p.z).normalize()
    b.v.copy(b.d).multiplyScalar(b.speed * (b.boost ? 1.25 : 1))
    b.v.addScaledVector(inward, Math.max(0, -b.v.dot(inward)) + (b.boost ? 29 : 18))
    b.v.y = clamp(b.v.y * 0.53, 5, 19)
    b.v.clampLength(0, MAX_SPEED)
  } else if (b.p.y > BANK * 0.84 && b.d.y > 0) {
    b.d.reflect(normal.copy(up).projectOnPlane(b.n).normalize())
  }
}
// Sweep a capsule along a tick against the vertical span of each short ribbon segment.
const delta = new V(),
  diff = new V(),
  edge = new V(),
  axis = new V(),
  temp = new V()
export function hits(b: Bike, o: Bike, tick: number) {
  if (o !== b && o.team === b.team) return false
  const trail = o.trail
  // Time alone is not enough at walking speed. Ignore the ribbon
  // still under the rear wheel until it has actually unspooled.
  let tail = 0
  delta.subVectors(b.p, b.old)
  for (let i = trail.length - 1; i > 0; i--) {
    const e = trail[i],
      a = trail[i - 1]
    if (tick - a.t >= LIFE) break
    if (o === b) {
      if (tail < 1.8) tail += a.p.distanceTo(e.p)
      if (tail < 1.8 || tick - e.t < 16 || (e.t <= b.rolled && b.rolled - e.t < 90)) continue
    }
    if (a.p.distanceToSquared(b.p) > 25) continue
    edge.subVectors(e.p, a.p)
    const len = edge.lengthSq()
    if (len < 1e-7) continue
    axis.crossVectors(edge, a.n).normalize()
    diff.subVectors(b.old, a.p)
    const dot = axis.dot(delta)
    const u = Math.abs(dot) < 1e-6 ? 1 : clamp(-axis.dot(diff) / dot)
    diff.addScaledVector(delta, u)
    diff.addScaledVector(edge, -clamp(diff.dot(edge) / len))
    diff.addScaledVector(a.n, -clamp(diff.dot(a.n), 0, HEIGHT))
    diff.addScaledVector(b.n, clamp(-diff.dot(b.n), 0, 1.22))
    if (diff.lengthSq() < 0.38 * 0.38) return true
  }
  return false
}
// Each bike is a capsule: wheelbase plus tyres long, one rider wide. The normal
// points from b to a at the closest pair of points, so a side scrape pushes
// sideways and a rear tap pushes forwards.
const HALF = 1.36,
  GIRTH = 1
export const contact = { normal: new V(), depth: 0, a: 0, b: 0 }
function overlap(a: Bike, b: Bike) {
  const along = a.d.dot(b.d),
    c = a.d.dot(diff),
    f = b.d.dot(diff),
    spread = 1 - along * along
  let s = clamp(spread > 1e-4 ? (along * f - c) / spread : -c / 2, -HALF, HALF)
  const t = clamp(along * s + f, -HALF, HALF)
  s = clamp(along * t - c, -HALF, HALF)
  const gap = contact.normal.copy(diff).addScaledVector(a.d, s).addScaledVector(b.d, -t).length()
  contact.depth = GIRTH - gap
  contact.a = s
  contact.b = t
  return gap < GIRTH
}
export function touching(a: Bike, b: Bike) {
  diff.subVectors(a.p, b.p)
  if (diff.lengthSq() > 25) return false
  // At 250 km/h two bikes can close 2.3 m in a tick and already lie side by
  // side at its end. Step along the tick to find how they actually met.
  temp.copy(diff)
  edge.subVectors(a.old, b.old)
  diff.copy(edge)
  const steps = overlap(a, b) ? 1 : 6
  let met = false
  for (let i = 1; i <= steps && !met; i++) {
    diff.lerpVectors(edge, temp, i / steps)
    met = overlap(a, b)
  }
  if (!met) return false
  // Crossed centre lines have no closest side. Use where the riders came from.
  const m = contact.normal
  if (m.lengthSq() < 1e-6) m.copy(edge)
  if (m.lengthSq() < 1e-6) m.copy(a.d).negate()
  m.normalize()
  return true
}
function velocity(b: Bike, out: V) {
  if (b.air) return out.copy(b.v)
  axis.crossVectors(b.d, b.n)
  return out
    .copy(b.d)
    .multiplyScalar(Math.cos(b.slip) * b.speed)
    .addScaledVector(axis, -Math.sin(b.slip) * b.speed)
    .add(b.push)
}
// Rolling tyres take the part of a hit that lines up with the wheels. The rest
// overcomes grip and skids the bike until friction wins.
function strike(b: Bike, m: V, impulse: number, arm: number) {
  if (b.air) {
    b.v.addScaledVector(m, impulse).clampLength(0, MAX_SPEED)
    return
  }
  const along = m.dot(b.d) * impulse
  b.push.addScaledVector(m, impulse).addScaledVector(b.d, -along)
  b.speed += along
  if (b.speed < 0) {
    b.push.addScaledVector(b.d, b.speed)
    b.speed = 0
  }
  b.speed = Math.min(b.speed, MAX_SPEED)
  b.push.projectOnPlane(b.n).clampLength(0, 30)
  // A hit ahead of or behind the middle turns the bike with it.
  const lateral = axis.crossVectors(b.d, b.n).dot(m) * impulse
  b.d.applyAxisAngle(b.n, clamp(-lateral * arm * 0.0045, -0.14, 0.14))
}
// Bikes weigh the same and barely rebound. The faster one gives up speed, the
// slower one takes it, and holding the throttle keeps shoving.
export function bounce(a: Bike, b: Bike) {
  if (!touching(a, b)) return
  const m = contact.normal
  const nudge = Math.min(contact.depth, 0.36) / 2
  a.p.addScaledVector(m, nudge)
  b.p.addScaledVector(m, -nudge)
  const closing = velocity(b, delta).sub(velocity(a, edge)).dot(m)
  if (closing <= 0) return
  const facing = a.d.dot(b.d)
  strike(a, m, closing * 0.54, contact.a)
  strike(b, m, closing * -0.54, contact.b)
  if (closing > 4) a.impact = b.impact = 10
  if (facing > -0.3) return
  // Nose to nose, the front wheels slide off each other. Pass on the side with
  // room, or on the right when perfectly square, so nobody stays pinned.
  diff.subVectors(b.p, a.p)
  for (const bike of [a, b]) {
    const lateral = axis.crossVectors(bike.d, bike.n).dot(diff)
    bike.d.applyAxisAngle(bike.n, lateral > 0.04 ? 0.05 : -0.05)
    diff.negate()
  }
}
// Slide sideways or backwards after a hit. Returns whether the bike moved.
export function skid(b: Bike) {
  const speed = b.push.length()
  if (!speed) return false
  b.p.addScaledVector(b.push, DT)
  if (b.push.dot(b.d) < 0) b.rolled = b.trail.at(-1)?.t ?? b.rolled
  b.push.multiplyScalar(Math.max(0, 1 - (42 * DT) / speed))
  return true
}
const aim = new V(),
  side = new V(),
  scan = new V()
const options = [0, 1, -1, 0.45, -0.45]
// Compare steering arcs at 2 m intervals against nearby hostile trail samples.
// Half-lock is a short turn followed by a straight, which lets a bot change lanes.
// Cache arcs for several entry speeds. At sprint speed allow for
// deceleration before full lock instead of probing an impossible U-turn.
const probes = [16, 24, 32, 40, 48, 56, 64, 70].map((speed) => {
  const turnRadius = speed / yawRate(speed, 0, 0)
  return options.map((turn) =>
    Array.from({ length: 17 }, (_, i) => {
      const length = (i + 1) * 2,
        arc = Math.min(length / turnRadius, Math.abs(turn) < 1 ? 0.45 : 2.3)
      const straight = length - turnRadius * arc
      return {
        x: turn ? Math.sin(arc) * turnRadius + straight * Math.cos(arc) : length,
        z: Math.sign(turn) * ((1 - Math.cos(arc)) * turnRadius + straight * Math.sin(arc)),
      }
    }),
  )
})
const risks = new Float32Array(options.length)
// Four tactics a rider can learn to read. Each bot draws one per round.
// 0 hunts, 1 traps exits, 2 guards a partner, 3 feints to draw out a boost.
function ai(b: Bike, g: Game) {
  if (b.air) return 0
  const { bikes, tick, skill, mapId } = g
  const round = g.score[0] + g.score[1] + g.seed
  const whim = quirk(g, b.id, round % 89)
  const role = Math.floor(whim * 4)
  const partner = role === 2 ? bikes.find((o) => o.alive && o !== b && o.team === b.team) : undefined
  const from = partner && partner.p.distanceToSquared(b.p) < 90 ** 2 ? partner : b
  const enemy = bikes
    .filter((o) => o.alive && o.team !== b.team)
    .sort((a, c) => a.p.distanceToSquared(from.p) - c.p.distanceToSquared(from.p))[0]
  if (!enemy) return 0
  side.crossVectors(b.d, b.n)
  const range = b.p.distanceTo(enemy.p)
  aim
    .copy(enemy.p)
    .addScaledVector(enemy.d, Math.min(19, range * 0.52))
    .sub(b.p)
  const lane = (b.id + round * 2) % 5
  const bearing = aim.dot(b.d)
  // Fan out. After passing an opponent, clear the crossing before turning back.
  if (tick < 165 + lane * 10 && range > 60) {
    aim.set(b.team ? -52 : 52, 0, (b.team ? 1 : -1) * ([8, 2, -18, 23, -29][lane] + (whim - 0.5) * 14))
    // Solid stacks fill the middle of some maps. Head for a gap from the start.
    chooseCrossing(b, mapId, aim)
  } else if (bearing < 0 && range < 76 && tick < 1500) aim.copy(b.d)
  else if (range > 46 && tick < 1500) aim.applyAxisAngle(up, (lane % 2 ? 1 : -1) * 0.34)
  else if (range < 24 && tick < 1500 && enemy.d.dot(b.d) < -0.3) aim.copy(b.d)
  // Break circular pursuit at range. Expert riders cut off the projected exit.
  if (skill === 2 && range < 68 && range > 12 && tick > 130) {
    aim
      .copy(enemy.p)
      .addScaledVector(enemy.d, Math.min(30, range * 0.78))
      .sub(b.p)
    if (aim.dot(b.d) < 0 && tick % 300 < 36) aim.copy(b.d)
  }
  if (skill > 0 && tick > 200) {
    // Lean on the exit rather than the bike, a beat before it gets there.
    if (role === 1 && range > 14 && range < 60)
      aim
        .copy(enemy.p)
        .addScaledVector(enemy.d, 12 + range * 0.7)
        .sub(b.p)
    // Close in, peel off, then come back across.
    if (role === 3 && range > 16 && range < 46 && (tick + b.id * 61) % 260 < 45)
      aim.copy(b.d).addScaledVector(side, (b.id + round) % 2 ? 0.8 : -0.8)
  }
  // If an opponent holds a long banked line, ride a shorter chord and
  // meet them at the exit. Following the tail at equal speed can last forever.
  const radius = Math.hypot(enemy.p.x, enemy.p.z)
  const sweep = (enemy.p.z * enemy.d.x - enemy.p.x * enemy.d.z) / (radius || 1)
  // Every so often drop off the wall instead. Two bikes chasing round the rim at
  // the same speed would never meet.
  const dive = (tick + b.id * 331) % 900 > 560
  if (
    tick > 1800 &&
    !dive &&
    radius > 158 &&
    Math.abs(sweep) > 0.68 &&
    range < 175 &&
    enemy.d.dot(b.d) > 0.22
  ) {
    const lead = clamp(range * 1.1 + 30, 56, 150)
    aim.copy(enemy.p).applyAxisAngle(up, (Math.sign(sweep) * lead) / radius)
    aim.y = enemy.p.y
    aim.sub(b.p)
  } else if (b.p.y > 9) {
    const launch = skill === 2 && b.d.y > 0.54 && range > 85 && !b.cooldown
    if (launch) return Key.gas | Key.boost
    const curve = lane % 2 ? -1 : 1
    aim.set(-b.p.x + curve * b.p.z * 0.48, -20, -b.p.z - curve * b.p.x * 0.48)
  }
  const chase = tick > 1800 && !dive && enemy.speed > 43
  return steer(b, bikes, tick, skill, mapId, false, false, false, range, chase)
}
// A steady value from 0 to 1 per rider and match. Bots differ a little in pace
// and line, so no two matches run the same.
export const quirk = (g: Game, id: number, extra = 0) =>
  ((g.seed % 1009) * 0.61803 + id * 0.37 + extra * 0.731) % 1
// Ride towards a point on flat ground, around any lethal light on the way.
export function steerTo(b: Bike, bikes: Bike[], tick: number, skill: number, to: V) {
  side.crossVectors(b.d, b.n)
  aim.subVectors(to, b.p)
  return steer(b, bikes, tick, skill, 'helix')
}
function objectiveAI(b: Bike, g: Game, o: Objective) {
  if (o.kind === 'blade' || o.kind === 'gp') return 0
  if (o.kind === 'parkour') return parkourInput(b, g)
  if (o.kind === 'death') return deathInput(b, g)
  if (b.air) return 0
  side.crossVectors(b.d, b.n)
  const race = o.kind === 'race'
  let brake = false
  if (race) brake = circuitAim(b, o, aim, (g.seed + g.stats[b.id].falls * 3) % 14)
  else {
    flagAim(b, g, o, aim)
    chooseCrossing(b, g.mapId, aim)
    if (b.p.y > 9) aim.set(-b.p.x, -20, -b.p.z)
  }
  return steer(b, g.bikes, g.tick, g.skill, g.mapId, race, brake, true)
}
function steer(
  b: Bike,
  bikes: Bike[],
  tick: number,
  skill: number,
  mapId: MapId,
  race = false,
  slow = false,
  objective = false,
  range = aim.length(),
  chase = false,
) {
  const angle = Math.atan2(aim.dot(side), aim.dot(b.d))
  const paths = probes[clamp(Math.round((b.speed - 16) / 8), 0, probes.length - 1)]
  const steps = skill === 0 ? 8 : skill === 2 || tick < 1500 ? paths[0].length : 10
  // Compare the predicted arcs with the actual rolling direction. The
  // bike can be pointing into the corner before the rear tyre catches up.
  const cos = Math.cos(b.slip),
    sin = Math.sin(b.slip)
  const ticksPerStep = 120 / Math.max(8, rideSpeed(b))
  risks.fill(0)
  if (mapId !== 'helix') postRisks(b, mapId, paths, risks)
  for (const other of bikes) {
    // Predict where moving bikes will meet. Leave the leading rider
    // their line and pass on the right in a symmetric head-on encounter.
    if (b !== other && other.alive && !other.phase && b.p.distanceToSquared(other.p) < 74 ** 2) {
      scan.subVectors(other.p, b.p)
      const forward = scan.dot(b.d)
      if (forward > 0 && Math.abs(scan.dot(b.n)) < 6) {
        const lateral = scan.dot(side)
        const vx = other.speed * other.d.dot(b.d)
        const vz = other.speed * other.d.dot(side)
        const gap = other.team === b.team ? 6.5 : 4.5
        for (let j = 0; j < options.length; j++) {
          for (let k = 0; k < steps; k++) {
            const t = ((k + 1) * ticksPerStep) / 60
            if (t > 0.78) break
            const p = paths[j][k]
            if ((p.x - forward - vx * t) ** 2 + (p.z - lateral - vz * t) ** 2 < gap * gap) {
              risks[j] = Math.max(risks[j], 2.8 / (0.3 + t))
              break
            }
          }
        }
      }
    }
    if (b !== other && other.team === b.team) continue
    for (let i = other.trail.length - 1; i >= 0; i -= 2) {
      const a = other.trail[i]
      if (b === other && tick - a.t < 18) continue
      scan.subVectors(a.p, b.p)
      if (scan.lengthSq() > 1444 || Math.abs(scan.dot(b.n)) > 3.7) continue
      const forward = scan.dot(b.d),
        lateral = scan.dot(side)
      const x = forward * cos - lateral * sin,
        z = lateral * cos + forward * sin
      if (x < 0) continue
      for (let j = 0; j < options.length; j++) {
        if (z * options[j] < -1.7) continue
        for (let k = 0; k < steps; k++) {
          const p = paths[j][k]
          if ((p.x - x) ** 2 + (p.z - z) ** 2 < 9) {
            if (tick - a.t + Math.floor(ticksPerStep * (k + 1)) < LIFE)
              risks[j] = Math.max(risks[j], 50 / (k + 1))
            break
          }
        }
      }
    }
  }
  let best = Infinity,
    key = 0
  for (let i = 0; i < options.length; i++) {
    const turn = options[i]
    const rank = Math.abs(angle - turn * 0.91) + risks[i] + Math.abs(turn - b.turn) * 0.08
    if (rank < best) {
      best = rank
      key = turn > 0 ? 8 : turn < 0 ? 4 : 0
    }
  }
  const sharp = Math.abs(angle) > 1.15
  const trouble = best > 4 || slow || (objective && sharp)
  const cruise = trouble ? 17 : chase ? 65 : race ? 41 + 6 * skill : 29 + 6 * skill
  if (trouble && b.speed > cruise + 4) return key | Key.brake
  const turbo =
    skill > 0 &&
    !b.cooldown &&
    best < 0.23 &&
    b.speed < 33 &&
    (objective ? race || range > 58 : range > 21 && range < (skill === 2 ? 67 : 40))
  return key | (b.speed < cruise ? Key.gas : 0) | (turbo ? Key.boost : 0)
}
// Compare clearances along the full protected exit, including the first unprotected turn.
function respawn(b: Bike, bikes: Bike[], tick: number) {
  const sample = new V()
  let best = -1,
    heading = 0
  for (let j = 0; j < 20; j++) {
    const angle = ((j + b.id * 2.5 + (b.team ? 0 : 10)) * Math.PI) / 10
    let gap = Infinity
    for (const r of [151, 130, 110]) {
      sample.set(Math.cos(angle) * r, 0, Math.sin(angle) * r)
      for (const other of bikes) {
        if (other.alive) gap = Math.min(gap, sample.distanceToSquared(other.p))
        if (b !== other && b.team === other.team) continue
        for (let i = 0; i < other.trail.length; i += 4) {
          const pt = other.trail[i]
          if (tick + PHASE - pt.t < LIFE) gap = Math.min(gap, sample.distanceToSquared(pt.p))
        }
      }
    }
    if (gap > best) {
      best = gap
      heading = angle
    }
  }
  const { lives, bot, keys, trail } = b
  Object.assign(b, new Bike(b.id, bikes.length), { lives, bot, keys, trail, phase: PHASE })
  b.d.set(-Math.cos(heading), 0, -Math.sin(heading))
  b.p.copy(b.d).multiplyScalar(-151)
  b.old.copy(b.p)
}

function ribbonAhead(b: Bike, bikes: Bike[], tick: number) {
  for (const o of bikes) {
    if (o !== b && o.team === b.team) continue
    for (let i = o.trail.length - 1; i >= 0 && tick - o.trail[i].t < LIFE; i -= 2) {
      const at = temp.subVectors(o.trail[i].p, b.p)
      const ahead = at.dot(b.d)
      if (ahead > -1 && ahead < 16 && at.lengthSq() - ahead * ahead < 9) return true
    }
  }
  return false
}
export type Status = 'ready' | 'race' | 'end' | 'over'
export class Game {
  bikes: Bike[] = []
  score = [0, 0]
  elapsed = 0
  stats: { kos: number; falls: number; top: number; flight: number; wall: number; domes?: number }[]
  crashes: { at: number; victim: number; owner: number }[] = []
  tick = 0
  timer = 150
  status: Status = 'ready'
  winner = -1
  practice = false
  lesson = false
  skill = 1
  // Varies what the bots try, so a rematch is a new fight.
  seed: number
  mapId: MapId
  threeLives: boolean
  sumo?: Dome
  objective?: Objective
  constructor(
    count = 2,
    bots = true,
    threeLives = false,
    teams = 0,
    seed = Math.floor(Math.random() * 4294967296),
    format?: Format,
    mapId?: MapId,
  ) {
    const selected = matchMap(mapId, format, teams)
    if (!selected) throw Error('Map does not support these rules')
    this.mapId = selected
    this.seed = seed >>> 0
    if (format) {
      if (teams || threeLives) throw Error('Conflicting match rules')
      this.objective = objectives(format, count)
      if (this.objective.kind === 'death' || this.objective.kind === 'parkour') {
        this.objective.flip = !!(seed & 1)
        this.objective.plan = (seed >>> 1) % 4
      }
      if (this.objective.kind === 'race') this.objective.flip = !!((seed >>> 4) & 1)
      if (this.objective.kind === 'blade') this.objective.runners = seed & 1
      if (this.objective.kind === 'gp') this.skill = gpSkill(this.mapId)
    }
    if (teams) {
      if (!validTeams(count, teams)) throw Error('Invalid team size')
      this.sumo = location(teams, seed, undefined, this.mapId)
      this.score = new Array(teams).fill(0)
      threeLives = false
    }
    this.threeLives = count > 1 && threeLives
    this.practice = count === 1
    this.stats = Array.from({ length: count }, () => ({ kos: 0, falls: 0, top: 0, flight: 0, wall: 0 }))
    this.bikes = Array.from({ length: count }, (_, i) => {
      const b = new Bike(i, count)
      this.alignSolo(b, count)
      b.lives = this.threeLives ? 3 : 1
      b.bot = bots && i > 0
      if (teams) lineUp(b, count, teams)
      if (this.objective) grid(b, count, this.objective, this.mapId)
      return b
    })
  }
  private alignSolo(b: Bike, count: number) {
    if (count === 1 && (this.mapId === 'foundry' || this.mapId === 'rift')) {
      b.p.set(-134, 0, 0)
      b.old.copy(b.p)
    }
  }
  step() {
    if (this.status === 'over') return
    if (this.status === 'ready') {
      if (--this.timer <= 0) this.status = 'race'
      return
    }
    if (this.status === 'end') {
      if (--this.timer <= 0) {
        const hunt = this.objective?.kind === 'blade' ? this.objective : undefined
        const more = hunt && hunt.round < ROUNDS - 1
        if (!more && (this.objective || this.sumo || this.threeLives || this.score.includes(3))) {
          if (hunt) this.winner = this.score[0] === this.score[1] ? -1 : Number(this.score[1] > this.score[0])
          this.status = 'over'
          return
        }
        // Teams trade places every round of Blade Run.
        if (hunt) this.objective = bladeState(1 - hunt.runners, hunt.round + 1)
        this.bikes = this.bikes.map((o, i) => {
          const b = new Bike(i, this.bikes.length)
          this.alignSolo(b, this.bikes.length)
          b.bot = o.bot
          if (this.objective) grid(b, this.bikes.length, this.objective, this.mapId)
          return b
        })
        this.crashes = []
        this.tick = 0
        this.timer = 120
        this.status = 'ready'
        this.winner = -1
      }
      return
    }
    this.tick++
    this.elapsed++
    while (this.crashes[0] && this.elapsed - this.crashes[0].at >= 210) this.crashes.shift()
    if (this.sumo) return sumoStep(this, this.sumo)
    if (this.objective?.kind === 'blade') return bladeStep(this, this.objective)
    if (this.objective?.kind === 'gp') return gpStep(this, this.objective)
    const o = this.objective,
      circuit = o?.kind === 'race'
    // The grid rolls out without ribbons. Rails, barriers and bike contact stay live.
    const emitTrails =
      (!circuit && o?.kind !== 'death' && o?.kind !== 'parkour') ||
      this.tick >= (circuit ? CIRCUIT_TRAIL_START : ROAD_TRAIL_START)
    for (const b of this.bikes) {
      // Protection lasts a little longer while a lethal ribbon lies just ahead.
      if (b.phase === 1 && b.grace < 90 && ribbonAhead(b, this.bikes, this.tick)) b.grace++
      else if (b.phase) b.phase--
      if (b.respawn && --b.respawn === 0) {
        if (!o) respawn(b, this.bikes, this.tick)
        else {
          const { keys, bot, trail } = b
          Object.assign(b, new Bike(b.id, this.bikes.length), { keys, bot, trail, phase: PHASE })
          grid(b, this.bikes.length, o, this.mapId)
        }
      }
    }
    const live = this.bikes.filter((b) => b.alive)
    for (const b of live) {
      const reaction = this.skill === 0 ? 10 : this.skill === 2 ? 3 : 5
      if (b.bot && (this.tick === 1 || this.tick % reaction === Math.floor(quirk(this, b.id) * reaction)))
        b.keys = o ? objectiveAI(b, this, o) : ai(b, this)
      if (o?.kind === 'death') deathMove(b, b.keys)
      else if (o?.kind === 'parkour') parkourMove(b, b.keys, this.mapId)
      else move(b, b.keys, circuit, this.mapId)
      const stats = this.stats[b.id]
      stats.top = Math.max(stats.top, Math.round(3.6 * rideSpeed(b)))
      if (b.air) stats.flight++
      else if (b.n.y < 0.71) stats.wall++
    }
    for (const b of this.bikes) {
      const t = b.trail
      while (t.length && this.tick - t[0].t >= LIFE) t.shift()
      // RESPAWN + PHASE covers the old trail lifetime. No cross-map segment is emitted.
      if (emitTrails && b.alive && !b.phase && (b.speed || b.air) && this.tick % 2 === 0)
        t.push({ p: b.p.clone().addScaledVector(b.d, -1.15), n: b.n.clone(), t: this.tick })
    }
    for (const b of live) {
      const obstacle =
        o?.kind === 'death'
          ? deathBlocked(b, this.tick)
          : o?.kind === 'parkour'
            ? parkourBlocked(b, this.tick, this.mapId)
            : circuit
              ? blocked(b)
              : this.mapId !== 'helix' && strikesPost(b, this.mapId)
      // The solo lesson keeps drawing a harmless trail to practise turning.
      if (this.lesson && this.practice && this.bikes.length === 1) continue
      if (b.phase && !obstacle) continue
      if (!obstacle)
        for (const other of live) if (b.id < other.id && other.alive && !other.phase) bounce(b, other)
      const owner = !obstacle ? this.bikes.find((o) => hits(b, o, this.tick)) : undefined
      // Stopping is a move, not a fortress. A solid parked bike blocks every
      // attack, so its engine blows if it sits out a last-team-standing fight.
      if (!o && !this.practice) b.idle = rideSpeed(b) < 2 ? b.idle + 1 : 0
      const stalled = b.idle >= PARK_LIMIT
      if (owner || obstacle || stalled) {
        this.stats[b.id].falls++
        if (owner && owner !== b) this.stats[owner.id].kos++
        this.crashes.push({ at: this.elapsed, victim: b.id, owner: owner?.id ?? (stalled ? -3 : -2) })
        b.alive = false
        b.boost = 0
        if (o || --b.lives > 0) b.respawn = RESPAWN
      }
    }
    if (o?.kind === 'death' || o?.kind === 'parkour') return deathStep(this, o)
    if (o) return circuit ? raceStep(this, o) : flagStep(this, o)
    const teams = new Set(this.bikes.filter((b) => b.lives > 0).map((b) => b.team))
    if (teams.size < (this.practice ? 1 : 2)) {
      this.status = 'end'
      this.timer = 140
      this.winner = teams.size ? [...teams][0] : -1
      if (this.winner >= 0) this.score[this.winner]++
    }
  }
}
