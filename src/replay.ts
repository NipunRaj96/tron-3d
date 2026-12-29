import { type Objective, copyObjective } from './objectives.ts'
import type { Dome } from './sumo.ts'
import { Game, Bike, LIFE, clamp, type Point } from './sim.ts'

const DURATION = 600,
  STRIDE = 22,
  CAPACITY = 204
type Sample = { objective?: Objective; dome?: Dome; tick: number; pose: Float32Array }
function capture(data: Float32Array, b: Bike) {
  const k = b.id * STRIDE
  b.p.toArray(data, k)
  b.d.toArray(data, k + 3)
  b.n.toArray(data, k + 6)
  b.v.toArray(data, k + 9)
  data[k + 12] = b.turn
  data[k + 13] = b.pitch
  data[k + 14] = b.speed
  data[k + 15] = b.boost
  data[k + 16] = Number(b.alive)
  data[k + 17] = Number(b.air)
  data[k + 18] = b.phase
  data[k + 19] = b.impact
  data[k + 20] = b.keys
  data[k + 21] = b.slip
}
function restore(b: Bike, a: Float32Array, z: Float32Array, t: number) {
  const k = b.id * STRIDE
  // Never interpolate across an elimination or teleport to the new spawn.
  if (a[k + 16] !== z[k + 16]) t = 0
  const lerp = (i: number) => a[k + i] + (z[k + i] - a[k + i]) * t
  b.p.set(lerp(0), lerp(1), lerp(2))
  b.d.set(lerp(3), lerp(4), lerp(5)).normalize()
  b.n.set(lerp(6), lerp(7), lerp(8)).projectOnPlane(b.d).normalize()
  b.v.set(lerp(9), lerp(10), lerp(11))
  b.turn = lerp(12)
  b.pitch = lerp(13)
  b.speed = lerp(14)
  b.boost = a[k + 15]
  b.alive = !!a[k + 16]
  b.air = !!a[k + 17]
  b.phase = a[k + 18]
  b.impact = a[k + 19]
  b.keys = a[k + 20]
  b.slip = lerp(21)
}

// Bike poses and mutable objective states are copied. Immutable ribbon points are shared with the live
// simulation and retained for one extra trail lifetime before the oldest frame.
export class Replay {
  frames: Sample[] = []
  tracks: Point[][] = []
  count = 0
  head = 0
  view: Game
  constructor(riders: number) {
    this.view = new Game(riders, false)
    this.view.status = 'race'
    this.tracks = Array.from({ length: riders }, () => [])
    this.frames = Array.from({ length: CAPACITY }, () => ({ tick: 0, pose: new Float32Array(riders * STRIDE) }))
  }
  at(index: number) {
    return this.frames[(this.head + index) % CAPACITY]
  }
  get end() {
    return this.count ? this.at(this.count - 1).tick : 0
  }
  get begin() {
    return this.count ? Math.max(this.end - DURATION, this.at(0).tick) : 0
  }
  record(g: Game) {
    this.view.mapId = g.mapId
    if (g.status === 'ready' || g.tick < this.end) {
      if (this.count) {
        this.count = this.head = 0
        for (const track of this.tracks) track.length = 0
      }
      if (g.status === 'ready') return
    }
    if (this.count && (g.tick === this.end || (g.status === 'race' && g.tick - this.end < 3))) return
    if (this.count === CAPACITY) {
      this.head = (this.head + 1) % CAPACITY
      this.count--
    }
    const frame = this.at(this.count++)
    frame.tick = g.tick
    frame.dome = g.sumo
    frame.objective = copyObjective(g.objective)
    for (const b of g.bikes) {
      capture(frame.pose, b)
      const track = this.tracks[b.id]
      const after = track.at(-1)?.t ?? -1
      let index = b.trail.length
      while (index && b.trail[index - 1].t > after) index--
      for (; index < b.trail.length; index++) track.push(b.trail[index])
      while (track.length && track[0].t <= this.begin - LIFE) track.shift()
    }
  }
  read(tick: number) {
    if (!this.count) throw Error('Empty replay')
    const g = this.view
    tick = clamp(tick, this.begin, this.end)
    g.tick = Math.floor(tick)
    let lo = 0,
      hi = this.count
    while (lo + 1 < hi) {
      const m = (lo + hi) >> 1
      if (this.at(m).tick <= tick) lo = m
      else hi = m
    }
    const a = this.at(lo),
      z = this.at(Math.min(hi, this.count - 1))
    g.sumo = a.dome
    g.objective = a.objective
    const t = (tick - a.tick) / Math.max(1, z.tick - a.tick)
    for (const b of g.bikes) {
      b.team = b.id % (g.sumo?.teams ?? 2)
      restore(b, a.pose, z.pose, t)
      b.trail.length = 0
      for (const pt of this.tracks[b.id])
        if (pt.t <= tick && tick - pt.t < (g.sumo ? 60 : g.objective?.kind === 'blade' ? 64 : LIFE))
          b.trail.push(pt)
    }
    return g
  }
}
