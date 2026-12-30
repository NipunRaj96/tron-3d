import type { Bike, Game } from './sim.ts'
import { bounce, clamp, hits, LIFE, MAX_SPEED, moveFlat, PARK_LIMIT, quirk, steerTo } from './sim.ts'
import { finish } from './objectives.ts'

// Bastion. Runners race along a raised causeway. Defenders ride underneath and
// jump across it from ramps, leaving a wall of light in the runners' way.
// All measurements are in metres, and all clocks are in simulation ticks.
export type Missile = {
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
export type Hunt = {
  kind: 'blade'
  round: number
  // The team that runs this round. The other one defends.
  runners: number
  // Everyone who has crossed the bridge, in order. Each of them has missiles.
  done: number[]
  // The tick at which the defenders win. Reaching the missiles buys time.
  until: number
  // By rider: who they are locking on to, and since which tick.
  targets: number[]
  since: number[]
  shots: Missile[]
  // The ramp each defending bot has settled on.
  plans: number[]
}
export const ROUNDS = 6,
  BLADE_TIME = 75 * 60,
  HUNT_TIME = 45 * 60,
  LOCK_TIME = 120,
  MISSILE_SPEED = 1.75,
  FIRE = 32
export const DECK = 8,
  EDGE = 10,
  START_X = -430,
  BLADE_FINISH = 430,
  DECK_START = START_X - 14,
  // Room past the finish to slow down before the drop.
  DECK_END = BLADE_FINISH + 34,
  LIMIT_X = 560,
  LIMIT_Z = 120
export const SHELTER = 20
// 80 km/h for a runner and 120 for a defender. A runner who has crossed hunts at
// the defenders' pace. Boost adds a quarter for as long as it lasts.
export const RUNNER_SPEED = 80 / 3.6,
  DEFENDER_SPEED = 120 / 3.6,
  BOOST = 1.25
export const shelters = [-258, -86, 86, 258]
// Short, and level with the bridge at the top. A jump skims the deck, so its
// light lies on the runners' platform rather than above it.
export const RAMP = { half: 9, lip: 11, foot: 30, height: 8.2 }
export const ramps = [-345, -172, 0, 172, 345].flatMap((x) => [
  { x: x - 27, side: 1 },
  { x: x + 27, side: -1 },
])
export function bladeState(runners = 1, round = 0): Hunt {
  return {
    kind: 'blade',
    round,
    runners,
    done: [],
    until: BLADE_TIME,
    targets: [],
    since: [],
    shots: [],
    plans: [],
  }
}
export function copyBlade(o: Hunt): Hunt {
  return {
    ...o,
    done: o.done.slice(),
    plans: o.plans.slice(),
    targets: o.targets.slice(),
    since: o.since.slice(),
    shots: o.shots.map((a) => ({ ...a })),
  }
}
export const isRunner = (b: Bike, o: Hunt) => b.team === o.runners
export const lockTime = (b: Bike, g: Game, o: Hunt) =>
  (o.targets[b.id] ?? -1) < 0 ? 0 : g.tick - o.since[b.id]
export const topSpeed = (b: Bike, o: Hunt) =>
  (isRunner(b, o) && !o.done.includes(b.id) ? RUNNER_SPEED : DEFENDER_SPEED) * (b.boost ? BOOST : 1)
export const onDeck = (b: Bike) => b.p.y > DECK - 1 && Math.abs(b.p.z) <= EDGE && b.p.x < DECK_END
export function bladeStart(b: Bike, count: number, o: Hunt) {
  const lane = Math.floor(b.id / 2)
  if (isRunner(b, o)) {
    b.p.set(START_X, DECK, (lane - (count / 2 - 1) / 2) * 4.4)
    b.d.set(1, 0, 0)
  } else {
    // Face along the course, already wide enough to swing into a ramp.
    const side = lane % 2 ? -1 : 1
    b.p.set(-190 + lane * 110, 0, side * 62)
    b.d.set(1, 0, 0)
  }
  b.old.copy(b.p)
}
const rampAt = (x: number, z: number) =>
  ramps.find((r) => Math.abs(x - r.x) < RAMP.half && z * r.side > RAMP.lip && z * r.side < RAMP.foot)
export function ground(x: number, z: number, y: number) {
  if (y > DECK - 1 && Math.abs(z) <= EDGE && x > DECK_START && x < DECK_END) return DECK
  const r = rampAt(x, z)
  return r ? RAMP.height * ((RAMP.foot - z * r.side) / (RAMP.foot - RAMP.lip)) ** 2 : 0
}
function kick(b: Bike, ax: 'x' | 'z', toward: number) {
  b.p[ax] = b.old[ax]
  if (b.air) {
    if (b.v[ax] * toward < 0) b.v[ax] *= -0.35
    return
  }
  if (b.d[ax] * toward >= 0) return
  b.d[ax] = toward * Math.max(0.15, Math.abs(b.d[ax]) * 0.6)
  b.d.normalize()
  if (!b.impact) b.speed *= 0.72
  b.impact = 8
}
// The same surface for local play, the server and client prediction.
export function bladeMove(b: Bike, keys: number, o: Hunt) {
  const p = b.p,
    y = p.y
  if (b.air) {
    b.old.copy(p)
    const over = Math.abs(p.z) < RAMP.lip && y > DECK - 1
    // No steering across the bridge, so nobody can ride along it.
    const steer = over && !isRunner(b, o) ? 0 : Number(!!(keys & 8)) - Number(!!(keys & 4))
    b.turn += (steer - b.turn) * 0.2
    if (b.cooldown) b.cooldown--
    if (b.boost) b.boost--
    if (b.impact) b.impact--
    b.slip = 0
    b.push.set(0, 0, 0)
    const turn = over && !isRunner(b, o) ? 0 : b.turn * 0.02,
      { x, z } = b.v
    b.v.x = x * Math.cos(turn) - z * Math.sin(turn)
    b.v.z = z * Math.cos(turn) + x * Math.sin(turn)
    b.v.y -= 32 / 60
    p.addScaledVector(b.v, 1 / 60)
  } else {
    b.n.set(0, 1, 0)
    b.d.y = 0
    b.d.normalize()
    moveFlat(b, keys)
  }
  for (const [ax, limit] of [
    ['x', LIMIT_X],
    ['z', LIMIT_Z],
  ] as const)
    if (Math.abs(p[ax]) > limit) kick(b, ax, -Math.sign(p[ax]))
  if (p.x < DECK_START + 1 && y > DECK - 1 && Math.abs(p.z) <= EDGE) kick(b, 'x', 1)
  if (!b.air) b.speed = Math.max(Math.min(b.speed, topSpeed(b, o)), b.speed - 1.5)
  // Force fields. A runner can ride through a shelter but not fall out of its
  // sides. Defenders cannot enter at all.
  if (p.y > DECK - 1 && p.y < DECK + 7) {
    const post = shelters.find((x) => Math.abs(p.x - x) < SHELTER)
    const within = Math.abs(p.z) < EDGE - 0.8,
      was = Math.abs(b.old.z) < EDGE - 0.8
    if (post !== undefined) {
      if (within !== was && Math.abs(b.old.x - post) < SHELTER) kick(b, 'z', Math.sign(p.z) * (was ? -1 : 1))
      else if (within && !isRunner(b, o)) kick(b, 'x', Math.sign(p.x - post))
    }
  }
  const h = ground(p.x, p.z, Math.max(y, p.y))
  if (b.air) {
    // Falling straight down has no heading of its own. Keep the last one, or the
    // bike would land facing nowhere and never move again.
    if (Math.hypot(b.v.x, b.v.z) > 0.5) b.d.set(b.v.x, b.v.y * 0.55, b.v.z).normalize()
    b.n.set(0, 1, 0).projectOnPlane(b.d).normalize()
    if (p.y > h) return
    if (h === DECK && !isRunner(b, o)) {
      // Skim over the deck and off the far side, at any speed.
      p.y = DECK
      b.v.y = 0
      b.v.z = (Math.sign(b.v.z) || 1) * Math.max(14, Math.abs(b.v.z))
      return
    }
    if (h - b.old.y > 1.3) {
      const r = rampAt(p.x, p.z)!
      kick(b, Math.abs(b.old.x - r.x) < RAMP.half ? 'z' : 'x', Math.sign(b.old.x - r.x) || 1)
      p.y = Math.max(0, p.y)
      return
    }
    p.y = h
    b.air = false
    b.impact = 9
    b.speed = clamp(Math.hypot(b.v.x, b.v.z) * 0.94, 0, MAX_SPEED)
    b.d.y = 0
    b.d.normalize()
    b.n.set(0, 1, 0)
    return
  }
  const r = rampAt(p.x, p.z)
  if (h > y + 1.3 && r) {
    if (rampAt(b.old.x, b.old.z) === r) {
      // Shoved right into it. Slide out by the shortest way.
      const wide = RAMP.half - Math.abs(p.x - r.x),
        deep = p.z * r.side - RAMP.lip
      if (deep < wide) p.z = r.side * (RAMP.lip - 0.05)
      else p.x = r.x + (Math.sign(p.x - r.x) || 1) * (RAMP.half + 0.05)
      return
    }
    // Ran into the side or the tall end of a ramp.
    if (Math.abs(b.old.x - r.x) >= RAMP.half) kick(b, 'x', Math.sign(b.old.x - r.x))
    else kick(b, 'z', Math.sign(b.old.z - r.side * 30))
    return
  }
  if (h < y - 1.3) {
    const from = rampAt(b.old.x, b.old.z)
    const launch = !!from && b.d.z * from.side < -0.3
    b.air = true
    b.v
      .copy(b.d)
      .multiplyScalar(b.speed)
      .setY(launch ? 2.5 : 0)
    return
  }
  p.y = h
  if (r) {
    const rise = (2 * RAMP.height * (RAMP.foot - p.z * r.side)) / (RAMP.foot - RAMP.lip) ** 2
    b.n.set(0, 1, rise * r.side).normalize()
    // Tilt the bike without turning it. Projecting onto the slope would shorten
    // only the uphill part each tick and steer the bike off the side.
    b.d.setY(-b.d.z * rise * r.side).normalize()
  }
}
// Light that a defender trails across the causeway falls onto its deck.
function emit(g: Game, b: Bike) {
  const p = b.p.clone().addScaledVector(b.d, -1.15)
  if (b.air && p.y > DECK - 1 && Math.abs(p.z) < RAMP.lip && p.x > DECK_START && p.x < DECK_END) p.y = DECK
  b.trail.push({ t: g.tick, p, n: b.air ? b.n.clone().set(0, 1, 0) : b.n.clone() })
}
export const trailLife = (b: Bike, o: Hunt) => (isRunner(b, o) ? 60 : LIFE)

export function closestRival(g: Game, b: Bike) {
  let best: Bike | undefined,
    distance = Infinity
  for (const r of g.bikes) {
    const len = r.p.distanceToSquared(b.p)
    if (!r.alive || r.team === b.team || len >= distance) continue
    best = r
    distance = len
  }
  return best
}
// The next ramp from which a defender can still cut in front of a runner.
export function bestRamp(g: Game, b: Bike, o: Hunt) {
  const lead = g.bikes
    .filter((r) => r.alive && isRunner(r, o) && onDeck(r) && !o.done.includes(r.id))
    .sort((p, q) => q.p.x - p.p.x)
  if (!lead.length) return
  const mates = g.bikes.filter((r) => r.alive && !isRunner(r, o))
  // Spread out over the runners, so that one light wall does not cover them all.
  const prey = lead[mates.indexOf(b) % lead.length] ?? lead[0]
  const pace = Math.max(16, prey.speed)
  const due = (r: (typeof ramps)[number]) => (r.x - 14 - prey.p.x) / pace
  let best = -1,
    cost = Infinity
  const kept = o.plans[b.id] ?? -1
  if (kept >= 0 && due(ramps[kept]) > 0) best = kept
  else
    ramps.forEach((r, i) => {
      const far = Math.abs(r.x - b.p.x)
      // Riding there, turning in and climbing. Turning round first takes longer.
      const ride =
        Math.hypot(far, r.side * (RAMP.foot + 20) - b.p.z) / 31 +
        2 +
        (b.d.x * (r.x - b.p.x) < 0 && far > 20 ? 1.2 : 0)
      const spare = due(r) - ride
      const taken = mates.some((m) => m !== b && o.plans[m.id] === i)
      const value = (spare < 0 ? 4 - spare * 3 : spare) + (taken ? 2.5 : 0)
      if (due(r) < 0.2 || value >= cost) return
      cost = value
      best = i
    })
  return best < 0 ? undefined : { index: best, ramp: ramps[best], prey, eta: due(ramps[best]) }
}
function to(b: Bike, x: number, z: number, limit: number) {
  const dx = x - b.p.x,
    dz = z - b.p.z
  const delta = Math.atan2(dz * b.d.x - dx * b.d.z, dx * b.d.x + dz * b.d.z)
  return (
    (Math.abs(delta) < 0.05 ? 0 : delta > 0 ? 8 : 4) |
    (b.speed > limit + 4 || (Math.abs(delta) > 1 && b.speed > 24) ? 2 : b.speed < limit ? 1 : 0)
  )
}
function climb(b: Bike, r: (typeof ramps)[number], speed: number) {
  const out = b.p.z * r.side
  const lined = Math.abs(b.p.x - r.x) < RAMP.half - 2 && out > RAMP.lip && b.d.z * r.side < -0.5
  if (lined) return to(b, r.x, r.side * (RAMP.lip - 30), speed)
  // Swing wide first, so the run-up is straight.
  const far = Math.abs(b.p.x - r.x)
  if (out < RAMP.foot + 9 || far > 15)
    return to(b, r.x + Math.sign(b.p.x - r.x) * 8, r.side * (RAMP.foot + 20), far > 24 ? 40 : 24)
  return to(b, r.x, r.side * RAMP.foot, 22)
}
function pilot(g: Game, b: Bike, o: Hunt) {
  if (b.air) {
    o.plans[b.id] = -1
    return 1
  }
  const nerve = quirk(g, b.id, o.round)
  const { skill, tick } = g
  const rivals = g.bikes.filter((r) => r.team !== b.team)
  if (!isRunner(b, o)) {
    const plan = bestRamp(g, b, o)
    // Cut across the nose of a runner on the lower level.
    const low = rivals
      .filter((r) => r.alive && !onDeck(r))
      .sort((p, q) => p.p.distanceToSquared(b.p) - q.p.distanceToSquared(b.p))[0]
    // Two hunt at a time. The rest keep their distance and circle, or the armed
    // runner would land in the middle of a pack.
    const closer = low
      ? g.bikes.filter(
          (m) => m.alive && m.team === b.team && m.p.distanceToSquared(low.p) < b.p.distanceToSquared(low.p),
        ).length
      : 0
    if (low && closer < 2 && (!plan || o.done.includes(low.id) || (b.id >> 1) % 2 === 0)) {
      const lead = clamp(b.p.distanceTo(low.p) / 45, 0.35, 1.5) * low.speed + 5
      return to(b, low.p.x + low.d.x * lead, low.p.z + low.d.z * lead, 58)
    }
    o.plans[b.id] = plan?.index ?? -1
    if (!plan) {
      const turn = tick / 200 + b.id
      return to(b, 150 + Math.cos(turn) * 150, Math.sin(turn) * 85, 45)
    }
    const out = b.p.z * plan.ramp.side - RAMP.lip
    // Time the jump to land in front of the runner, better with skill. Creep up
    // the ramp, then go flat out when only the ride is left.
    const wait = plan.eta + 0.25 + (nerve - 0.4) * [0.7, 0.45, 0.25][skill]
    const ride = (Math.sqrt(b.speed * b.speed + 48 * Math.max(0, out)) - b.speed) / 24 + 0.35
    const speed = out > 4 && wait > ride ? 7 : 40
    return climb(b, plan.ramp, speed)
  }
  if (onDeck(b) && !o.done.includes(b.id)) {
    const lane = ((b.id >> 1) - 1.5) * 3.2 + (nerve - 0.5) * 5
    const ride = to(b, b.p.x + 26, lane, 24)
    const stop = (b.speed * b.speed) / 86 + 5
    const reach = stop + b.speed * [0.12, 0.2, 0.28][skill]
    for (const r of rivals) {
      // Light already across the deck.
      if (
        r.trail.some((q) => {
          const ahead = q.p.x - b.p.x
          return (
            ahead > -1 &&
            ahead < reach &&
            q.p.y > DECK - 0.5 &&
            Math.abs(q.p.z) < EDGE &&
            // It takes a moment to see new light and grab the brake.
            tick - q.t > [36, 30, 25][skill] &&
            LIFE - (tick - q.t) > (ahead / Math.max(8, b.speed)) * 60
          )
        })
      )
        return (ride & 12) | 2
      // A defender about to jump. Hold back if there is still room to stop.
      const jump = ramps.find((q) => Math.abs(r.p.x - q.x) < RAMP.half && r.p.z * q.side > 0)
      if (!r.alive || !jump || r.d.z * jump.side > -0.6 || r.speed < 14) continue
      const ahead = jump.x - b.p.x,
        due = (r.p.z * jump.side) / r.speed
      // Nobody reads every jump, not even an expert.
      const spotted = (nerve * 7 + jump.x * 0.0137 + r.id * 0.29 + 9) % 1 < [0.35, 0.5, 0.65][skill]
      if (spotted && ahead > stop && ahead < stop + 14 + skill * 3 && due < 0.75 + skill * 0.1)
        return (ride & 12) | 2
    }
    const clear = rivals.every((r) => !r.alive || Math.abs(r.p.x - b.p.x) > 60)
    return ride | (skill && clear && !b.cooldown ? 16 : 0)
  }
  const foe = closestRival(g, b)
  if (o.done.includes(b.id) && foe) {
    if (b.p.y > 1) return to(b, b.p.x + 40, b.p.z, 40)
    // Aim from a distance. Chasing means riding into their light, and a parked
    // bike cannot turn, so break away first when a defender is too close.
    const prey = g.bikes[o.targets[b.id]] ?? foe
    const near = foe.p.distanceTo(b.p)
    // Break away for a few seconds at a time, then turn and fight.
    if (near < 45 && lockTime(b, g, o) < 50 && (tick + b.id * 97) % 420 < 230) {
      const away = b.p.clone().addScaledVector(b.d, 40)
      away.x += ((b.p.x - foe.p.x) / near) * 30 - b.p.x * 0.09
      away.z += ((b.p.z - foe.p.z) / near) * 30 - b.p.z * 0.4
      return steerTo(b, rivals, tick, skill, away) | (b.cooldown ? 0 : 16)
    }
    const lethal = rivals.some((r) =>
      r.trail.some((q) => {
        const x = q.p.x - b.p.x,
          z = q.p.z - b.p.z,
          ahead = x * b.d.x + z * b.d.z
        return q.p.y < 3 && ahead > 0 && ahead < 8 + b.speed && Math.abs(z * b.d.x - x * b.d.z) < 5
      }),
    )
    const drive = lethal ? steerTo(b, rivals, tick, skill, prey.p) : to(b, prey.p.x, prey.p.z, 24)
    return drive | (lockTime(b, g, o) >= LOCK_TIME ? FIRE : 0)
  }
  // Knocked off. Ride back up from the next ramp ahead, slowly enough to land.
  const back = ramps.find((r) => r.x > b.p.x - 20 && r.side === (Math.sign(b.p.z) || 1))
  if (back) {
    const danger = steerTo(b, rivals, tick, skill, foe?.p ?? b.p)
    const near = rivals.some((r) => r.trail.some((q) => q.p.distanceToSquared(b.p) < 260 && q.p.y < 3))
    return near && b.p.y < 1 ? danger : climb(b, back, 21)
  }
  return steerTo(b, rivals, tick, skill, b.p.clone().addScaledVector(b.d, 30))
}
function eliminate(g: Game, victim: Bike, owner: number) {
  if (!victim.alive) return
  victim.alive = false
  victim.lives = victim.boost = victim.respawn = 0
  g.stats[victim.id].falls++
  if (owner >= 0) g.stats[owner].kos++
  g.crashes.push({ at: g.elapsed, victim: victim.id, owner })
}
// Point the bike at a defender for two seconds to lock on. One missile each.
function aimed(b: Bike, r: Bike | undefined, o: Hunt) {
  if (!r?.alive || r.team === b.team) return -1
  const dx = r.p.x - b.p.x,
    dz = r.p.z - b.p.z,
    len = Math.hypot(dx, dz) || 1
  const facing = (dx * b.d.x + dz * b.d.z) / len / (Math.hypot(b.d.x, b.d.z) || 1)
  // Close up, a small swerve is a wide angle.
  return len < 210 && facing > (len < 30 ? 0.75 : 0.88) ? facing : -1
}
function weapon(g: Game, b: Bike, o: Hunt) {
  // They only work on the lower level, never from the safety of the bridge.
  if (b.p.y > DECK - 1) return
  let target = o.targets[b.id] ?? -1
  // Someone else's missile is already on its way there. Pick another.
  if (o.shots.some((s) => s.target === target)) target = -1
  // Looking away drains the lock four times as fast as it builds.
  if (target >= 0 && aimed(b, g.bikes[target], o) < 0) {
    o.since[b.id] += 4
    if (o.since[b.id] >= g.tick || !g.bikes[target].alive) target = -1
  }
  if (target < 0) {
    let best = 0
    for (const r of g.bikes) {
      if (o.shots.some((s) => s.target === r.id)) continue
      const value = aimed(b, r, o)
      if (value <= best) continue
      best = value
      target = r.id
    }
    o.since[b.id] = g.tick
  }
  o.targets[b.id] = target
  if (target < 0 || aimed(b, g.bikes[target], o) < 0 || !(b.keys & FIRE) || lockTime(b, g, o) < LOCK_TIME)
    return
  o.shots.push({
    by: b.id,
    target,
    x: b.p.x,
    y: b.p.y + 1.4,
    z: b.p.z,
    dx: b.d.x,
    dy: 0.25,
    dz: b.d.z,
    t: g.tick,
  })
  o.targets[b.id] = -1
}
function fly(g: Game, o: Hunt) {
  o.shots = o.shots.filter((s) => {
    const r = g.bikes[s.target]
    if (!r.alive) return false
    const dx = r.p.x - s.x,
      dy = r.p.y + 1 - s.y,
      dz = r.p.z - s.z
    const dist = Math.hypot(dx, dy, dz)
    if (dist < 2.8) {
      eliminate(g, r, s.by)
      return false
    }
    // Bank harder as it closes in and as time passes. It never misses.
    const k = Math.min(1, (dist < 16 ? 0.8 : 0.16) + (g.tick - s.t) * 0.004)
    s.dx += (dx / dist - s.dx) * k
    s.dy += (dy / dist - s.dy) * k
    s.dz += (dz / dist - s.dz) * k
    const step = MISSILE_SPEED / Math.max(0.01, Math.hypot(s.dx, s.dy, s.dz))
    s.x += s.dx * step
    s.y = Math.max(0.6, s.y + s.dy * step)
    s.z += s.dz * step
    return true
  })
}
export function bladeStep(g: Game, o: Hunt) {
  const every = [9, 6, 3][g.skill]
  for (const b of g.bikes) {
    if (!b.alive) continue
    if (b.bot && (g.tick === 1 || g.tick % every === b.id % every)) b.keys = pilot(g, b, o)
    // Settle on a ramp for a player too, so the arrow on screen does not jump about.
    else if (!b.bot && !isRunner(b, o) && g.tick % 12 === 0)
      o.plans[b.id] = b.air ? -1 : (bestRamp(g, b, o)?.index ?? -1)
    bladeMove(b, b.keys, o)
    const stats = g.stats[b.id]
    stats.top = Math.max(stats.top, Math.round(b.speed * 3.6))
    if (b.air) stats.flight++
    if (isRunner(b, o) && onDeck(b) && b.p.x >= BLADE_FINISH && !o.done.includes(b.id)) {
      if (!o.done.length) o.until = Math.max(BLADE_TIME, g.tick + HUNT_TIME)
      o.done.push(b.id)
    }
  }
  for (const b of g.bikes) {
    while (b.trail.length && g.tick - b.trail[0].t >= trailLife(b, o)) b.trail.shift()
    if (!b.alive) continue
    for (const r of g.bikes) if (r.id > b.id && r.alive) bounce(b, r)
    if (g.tick % 2 === 0 && (b.speed > 1 || b.air)) emit(g, b)
  }
  // Only a defender's light is lethal, and only to runners.
  for (const b of g.bikes) {
    if (!b.alive || !isRunner(b, o)) continue
    const owner = g.bikes.find((r) => !isRunner(r, o) && hits(b, r, g.tick))
    if (owner) eliminate(g, b, owner.id)
    // Waiting is fine up on the course. On the lower level nobody can hit a
    // parked bike, so its engine blows, as in the other battles.
    b.idle = b.speed < 2 && !b.air && b.p.y < 1 ? b.idle + 1 : 0
    if (b.idle >= PARK_LIMIT) eliminate(g, b, -3)
  }
  for (const b of g.bikes) if (b.alive && o.done.includes(b.id)) weapon(g, b, o)
  fly(g, o)
  const left = [0, 0]
  for (const b of g.bikes) left[b.team] += Number(b.alive)
  const defenders = 1 - o.runners
  if (left[o.runners] && left[defenders] && g.tick < o.until) return
  const winner = left[o.runners] && !left[defenders] ? o.runners : defenders
  g.score[winner]++
  finish(g, winner)
}
