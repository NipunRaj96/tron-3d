import { Key } from './sim.ts'

// Start through the lower deck at normal speed. Boost on approach, then
// use each available charge to exercise the ramps, banks and airborne camera.
export function trialKeys(tick: number) {
  return Key.gas | (tick >= 130 ? Key.boost : 0)
}

// Use rAF intervals including missed refreshes. "1% low" uses the mean
// duration of the slowest 1% of rendered frames, in milliseconds.
export function summary(ms: number[]) {
  const sorted = [...ms].sort((a, b) => a - b)
  const tail = sorted.slice(-Math.max(1, Math.ceil(ms.length / 100)))
  const fps = (a: number[]) => (1000 * a.length) / a.reduce((n, t) => n + t, 0)
  return {
    average: fps(sorted),
    low: fps(tail),
    p95: sorted[Math.ceil(0.95 * sorted.length) - 1],
    long: sorted.filter((t) => t > 20).length,
  }
}

export class Trial {
  samples: number[] = []
  minWidth = Infinity
  maxWidth = 0
  // Bound even unlimited Free Ride sessions to the most recent 65,536 frames.
  private first = 0
  private total = 0
  private tags: { frame: number; label: string }[] = []
  private previous = ''
  private width = 0
  private static readonly LIMIT = 65536
  mark(label: string) {
    this.tags.push({ frame: this.total, label })
  }
  add(ms: number, width: number, phase = '', crash = false) {
    if (width !== this.width) {
      this.width = width
      this.tags.push({ frame: this.total, label: width + 'px' })
    }
    if (phase !== this.previous) {
      this.previous = phase
      this.tags.push({ frame: this.total, label: phase })
    }
    if (crash) this.tags.push({ frame: this.total, label: 'crash' })
    this.total++
    // Keep only tags for the current window.
    while (this.tags[0] && this.tags[0].frame < this.total - Trial.LIMIT) this.tags.shift()
    if (this.samples.length === Trial.LIMIT) {
      this.samples[this.first] = ms
      this.first = (this.first + 1) % Trial.LIMIT
    } else this.samples.push(ms)
    this.minWidth = Math.min(this.minWidth, width)
    this.maxWidth = Math.max(this.maxWidth, width)
  }

  report() {
    const samples = this.samples.slice(this.first).concat(this.samples.slice(0, this.first))
    if (!samples.length) return
    return {
      ...summary(samples),
      minRenderWidth: this.minWidth,
      maxRenderWidth: this.maxWidth,
      events: this.tags.map(({ frame, label }) => ({ frame: frame - (this.total - samples.length), label })),
      frameCount: samples.length,
      frameIntervalsMs: samples.map((t) => Math.round(t * 1000) / 1000),
    }
  }
}

// Four teams of two. Standard bots enter the dome, make contact and
// relocate at 20 seconds. Keep the inputs reproducible across presets.
export const SUMO_TEST_SEED = 277403
// Bots vary by match, so every other benchmark uses one fixed match as well.
export const TEST_SEED = 12

// Average interval per column, grouped by elapsed time. Record the single
// worst frame separately so a stutter doesn't vanish into the average.
export function pacing(samples: number[], width = 60) {
  const span = samples.reduce((a, b) => a + b, 0)
  const buckets = Array.from({ length: width }, () => ({ ms: 0, count: 0, worst: 0 }))
  let elapsed = 0
  for (const ms of samples) {
    const bucket = buckets[Math.min(width - 1, Math.floor((width * elapsed) / (span || 1)))]
    bucket.ms += ms
    bucket.count++
    bucket.worst = Math.max(bucket.worst, ms)
    elapsed += ms
  }
  return buckets.map((b) => ({ mean: b.ms / (b.count || 1), worst: b.worst }))
}

const clampStep = (n: number) => Math.max(0.6, Math.min(0.86, n))

// Separate isolated stalls from sustained GPU load, and wait longer to
// increase detail after a failed increase. All tiers keep 60 Hz physics.
export const MIN_SCALE = 0.35
export class Resolution {
  scale: number
  // Resolution made no difference, so the display or CPU sets the pace. A 30 Hz
  // battery saver, for example. Stop trading away detail for nothing.
  capped = false
  private slowest = 0
  constructor(saved = NaN) {
    this.scale = saved >= MIN_SCALE && saved <= 1 ? saved : 0.86
  }
  private cool = 0
  private stable = 0
  private ceiling = 1
  observe(average: number, p95: number) {
    const prev = this.scale
    if (this.capped) return false
    if (this.cool > 0 && --this.cool === 0) this.ceiling = 1
    if ((average > 17.65 && p95 > 17.2) || p95 > 23 || average > 21) {
      this.stable = 0
      if (prev === MIN_SCALE && average > this.slowest * 0.88) {
        this.capped = true
        this.scale = 0.65
        return true
      }
      this.slowest = Math.max(this.slowest, average)
      // Shading cost follows the pixel count, so aim straight for the budget
      // when far off it. Small overruns step down gently.
      this.scale = Math.max(
        MIN_SCALE,
        average > 22 ? prev * clampStep(Math.sqrt(15.5 / average)) : prev - 0.065,
      )
      this.ceiling = this.scale
      this.cool = 14
    } else if (average >= 16.94 || p95 >= 18) this.stable = 0
    else if (++this.stable >= 7 && this.scale < this.ceiling) {
      this.stable = this.slowest = 0
      this.scale = Math.min(this.ceiling, this.scale + 0.05)
    }
    return prev !== this.scale
  }
}

// Keep the latest samples for long matches. Round-trip time includes server
// processing and excludes time waiting for the next poll.
export class RoundTrips {
  private samples: number[] = []
  private count = 0
  add(ms: number) {
    if (Number.isFinite(ms) && ms >= 0) this.samples[this.count++ % 4096] = Math.round(ms)
  }
  report() {
    if (!this.samples.length) return
    const sorted = this.samples.slice().sort((a, b) => a - b)
    const value = (p: number) => sorted[Math.ceil(sorted.length * p) - 1]
    return { samples: sorted.length, medianMs: value(0.5), p95Ms: value(0.95), maxMs: sorted.at(-1) }
  }
}
