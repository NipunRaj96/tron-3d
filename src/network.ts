import { bladeMove, MISSILE_SPEED, trailLife, type Missile } from './blade.ts'
import { gpMove } from './gp.ts'
import { parkourMove } from './parkour.ts'
import type { MapId } from './maps.ts'
import { deathMove } from './death.ts'
import { copyObjective, type Format } from './objectives.ts'
import { drive, shove } from './sumo.ts'
import { Bike, clamp, Game, LIFE, move } from './sim.ts'
import { Vector3 } from 'three'
export type Player = { id: number; name?: string; ready: boolean; away?: boolean }
export type Lobby = {
  type: 'lobby'
  mapId?: MapId
  format?: Format
  code: string
  count: number
  players: Player[]
  id: number
  host: number
  teams: number
  fill: boolean
  queue: boolean
  threeLives: boolean
}
const round = (v: number) => Math.round(v * 1000) / 1000
export function snapshot(g: Game, from: number) {
  return {
    type: 'state' as const,
    mapId: g.mapId,
    tick: g.tick,
    sumo: g.sumo,
    objective: copyObjective(g.objective),
    full: from === 0,
    elapsed: g.elapsed,
    crashes: g.crashes,
    stats: g.stats,
    threeLives: g.threeLives,
    status: g.status,
    winner: g.winner,
    timer: g.timer,
    score: g.score,
    bikes: g.bikes.map((b) => ({
      team: b.team,
      p: b.p.toArray().map(round),
      d: b.d.toArray().map(round),
      n: b.n.toArray().map(round),
      v: b.v.toArray().map(round),
      push: b.push.toArray().map(round),
      alive: b.alive,
      bot: b.bot,
      lives: b.lives,
      phase: b.phase,
      respawn: b.respawn,
      speed: round(b.speed),
      air: b.air,
      turn: round(b.turn),
      slip: round(b.slip),
      pitch: round(b.pitch),
      impact: b.impact,
      idle: b.idle,
      keys: b.keys,
      boost: b.boost,
      brakeHeld: b.brakeHeld,
      cooldown: b.cooldown,
      points: b.trail
        .filter((t) => t.t > from)
        .map((t) => [t.t, ...t.p.toArray().map(round), ...t.n.toArray().map(round)]),
    })),
  }
}
export type Frame = ReturnType<typeof snapshot>
export const teamCount = (g: Game) => g.sumo?.teams ?? (g.objective?.kind === 'gp' ? g.bikes.length : 2)
export const life = (g: Game, b: Bike) =>
  g.sumo ? 60 : g.objective?.kind === 'blade' ? trailLife(b, g.objective) : LIFE
export function receive(g: Game, p: Frame) {
  const reset = p.full || p.tick < g.tick || p.status === 'ready'
  if (p.mapId) g.mapId = p.mapId
  g.sumo = p.sumo
  g.objective = p.objective
  g.threeLives = p.threeLives
  g.status = p.status
  g.elapsed = p.elapsed
  g.stats = p.stats
  g.crashes = p.crashes
  g.tick = p.tick
  g.timer = p.timer
  g.winner = p.winner
  g.score = p.score
  p.bikes.forEach(({ p, d, n, v, push, points, ...state }, i) => {
    const b = g.bikes[i]
    Object.assign(b, state)
    b.p.fromArray(p)
    b.d.fromArray(d).normalize()
    b.n.fromArray(n).normalize()
    b.v.fromArray(v)
    b.push.fromArray(push)
    if (reset) b.trail = []
    while (b.trail.length && g.tick - b.trail[0].t >= life(g, b)) b.trail.shift()
    // A complete rejoin frame can overlap the next room delta by two simulation ticks.
    for (const pt of points)
      if (pt[0] > (b.trail.at(-1)?.t ?? -1))
        b.trail.push({ t: pt[0], p: new Vector3().fromArray(pt, 1), n: new Vector3().fromArray(pt, 4) })
  })
}
// Missiles cover almost six metres between frames. Carry them onward.
function fly(shots: Missile[], ticks: number) {
  return shots.map((s) => {
    const step = (MISSILE_SPEED * ticks) / Math.max(0.01, Math.hypot(s.dx, s.dy, s.dz))
    return { ...s, x: s.x + s.dx * step, y: s.y + s.dy * step, z: s.z + s.dz * step }
  })
}
// Client-only prediction. Scores, trail events and crashes always come from the host.
export class Prediction {
  base: Game
  elapsed = 0
  predicted: Bike[]
  constructor(count: number, threeLives = false, teams = 0, format?: Format, mapId?: MapId) {
    this.base = new Game(count, false, threeLives, teams, undefined, format, mapId)
    this.predicted = this.base.bikes.map((b) => new Bike(b.id, count))
  }
  displayTick = 0
  // Inputs still on their way to the server when the last frame was sent.
  private sent: { at: number; keys: number }[] = []
  private held(at: number) {
    let keys = 0
    for (const s of this.sent) {
      if (s.at > at) break
      keys = s.keys
    }
    return keys
  }
  private arrived?: number
  sync(data: Frame, now?: number) {
    const prior = this.base.sumo
    receive(this.base, data)
    this.elapsed = 0
    this.arrived = now
    if (data.full || data.status !== 'race' || prior?.index !== data.sumo?.index) this.displayTick = data.tick
  }
  update(g: Game, id: number, keys: number, dt: number, rtt = 0, now?: number) {
    this.elapsed =
      this.arrived !== undefined && now !== undefined
        ? Math.max(0, (now - this.arrived) / 1000)
        : this.elapsed + dt
    const h = this.base
    const racing = h.status === 'race'
    // Approximate transit with half the round trip. Never advance more than
    // 200 ms or simulate a verdict across a dome change. The timer may reach
    // zero while the final authoritative update is still in flight.
    const age = Math.min(12, this.elapsed * 60 + Math.max(0, rtt) * 0.03)
    const left = h.sumo ? h.sumo.deadline - h.tick : Infinity
    // A frame shows the match before anything pressed during the last round
    // trip. Replay those inputs in order, or each frame would undo a fresh turn
    // or brake until the server catches up.
    const latency = clamp(rtt, 0, 350)
    const since = this.elapsed * 1000
    const ownSteps = now === undefined ? 0 : clamp(Math.round((since + latency) * 0.06), 2, 24)
    if (now !== undefined) {
      if (this.sent.at(-1)?.keys !== keys) this.sent.push({ at: now, keys })
      while (this.sent.length > 1 && this.sent[1].at < now - 1500) this.sent.shift()
    }
    // Courses move their hazards by the clock. Draw them at the moment the
    // rider's own bike has reached.
    const course = h.objective?.kind === 'death' || h.objective?.kind === 'parkour'
    const lead =
      !racing || h.sumo ? 0 : course && ownSteps ? ownSteps : Math.min(12, Math.round(this.elapsed * 60))
    this.displayTick =
      h.sumo && racing ? Math.min(h.sumo.deadline, Math.max(this.displayTick, h.tick + age)) : h.tick
    Object.assign(g, {
      mapId: h.mapId,
      sumo: h.sumo,
      objective:
        h.objective?.kind === 'blade' && lead
          ? { ...h.objective, shots: fly(h.objective.shots, lead) }
          : h.objective,
      elapsed: h.elapsed,
      stats: h.stats,
      crashes: h.crashes,
      threeLives: h.threeLives,
      status: h.status,
      tick: h.tick + lead,
      timer: h.timer,
      winner: h.winner,
      score: h.score,
    })
    for (const predicted of this.predicted) {
      const src = h.bikes[predicted.id]
      predicted.p.copy(src.p)
      predicted.d.copy(src.d)
      predicted.n.copy(src.n)
      predicted.v.copy(src.v)
      predicted.push.copy(src.push)
      const { air, pitch, speed, turn, slip, cooldown, boost, impact, alive, team, brakeHeld } = src
      Object.assign(predicted, {
        air,
        pitch,
        speed,
        turn,
        slip,
        cooldown,
        boost,
        impact,
        alive,
        team,
        brakeHeld,
      })
      predicted.keys = src.id === id ? keys : src.keys
      if (racing && alive && !h.sumo) {
        const own = src.id === id
        const steps = (own && ownSteps) || Math.min(12, Math.round(this.elapsed * 60) + (own ? 2 : 0))
        for (let j = 0; j < steps; j++) {
          if (own && ownSteps) predicted.keys = this.held(now! - ((steps - 1 - j) * 1000) / 60)
          if (h.objective?.kind === 'death') deathMove(predicted, predicted.keys)
          else if (h.objective?.kind === 'parkour') parkourMove(predicted, predicted.keys, h.mapId)
          else if (h.objective?.kind === 'gp') gpMove(predicted, predicted.keys, h.mapId)
          else if (h.objective?.kind === 'blade') bladeMove(predicted, predicted.keys, h.objective)
          else move(predicted, predicted.keys, h.objective?.kind === 'race', h.mapId)
        }
        if (own) predicted.keys = keys
      }
    }
    if (h.sumo && racing) {
      // All bikes must reach the same instant before solving contact.
      // Impulses are visual only. Never write to the authoritative history.
      const steps = Math.min(left, 12, Math.round(age) + 1)
      for (let j = 0; j < steps; j++) {
        for (const b of this.predicted) if (b.alive) drive(b, b.keys, h.mapId)
        for (const a of this.predicted)
          if (a.alive)
            for (const b of this.predicted) if (b.alive && a.id < b.id) shove(a, b, h.tick + j + 1, h.mapId)
      }
    }
    g.bikes.forEach((b, i) => {
      const src = h.bikes[i],
        predicted = this.predicted[i]
      const { alive, trail, impact } = src
      const blend =
        !racing || !alive || b.p.distanceToSquared(predicted.p) > Math.max(15, (predicted.speed * dt * 4) ** 2)
          ? 1
          : 1 - Math.exp(-dt * (i === id ? 38 : 24))
      b.p.lerp(predicted.p, blend)
      b.n.lerp(predicted.n, blend).normalize()
      b.d.lerp(predicted.d, blend).normalize()
      b.v.copy(predicted.v)
      Object.assign(b, {
        team: src.team,
        bot: src.bot,
        lives: src.lives,
        respawn: src.respawn,
        idle: src.idle,
        phase: src.phase,
        alive,
        trail,
        air: predicted.air,
        keys: predicted.keys,
        impact,
        speed: predicted.speed,
        turn: predicted.turn,
        slip: predicted.slip,
        boost: predicted.boost,
        brakeHeld: predicted.brakeHeld,
        cooldown: predicted.cooldown,
        pitch: predicted.pitch,
      })
    })
  }
}
