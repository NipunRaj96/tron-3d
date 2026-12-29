import { Vector3 } from 'three'
import { type Bike, clamp, rideSpeed, Key, thrust, yawRate } from './sim.ts'

// Render-only chassis response. The server owns the two tyre contact paths.
// The lean target follows lateral acceleration, with a cap for arcade speeds.
export class Suspension {
  lean = 0
  tuck = 0
  spin = 0
  fork = 0
  brake = 0
  travel = 0
  velocity = 0
  pitch = 0
  look = 0
  airborne = false
  private previous = new Vector3()
  private delta = new Vector3()
  update(b: Bike, sumo: boolean, dt: number, reset: boolean) {
    const speed = rideSpeed(b, sumo)
    const rolling = sumo ? b.v.dot(b.d) : speed
    const brake = !b.air && !!(b.keys & Key.brake) && rolling > 1
    const rate = reset ? 1 : 1 - Math.exp(-dt * 14)
    this.brake += ((brake ? 1 : 0) - this.brake) * rate
    const torque = thrust(b.boost)
    const yaw =
      b.turn *
      (sumo
        ? clamp(rolling / 12, -1, 1) * (3.95 - clamp(speed / 36) * 1.86)
        : yawRate(b.speed, torque, this.brake))
    const bank = b.air ? b.turn * 0.23 : clamp(Math.atan((yaw * rolling) / 70), -0.82, 0.82)
    this.lean += (bank - this.lean) * rate
    this.fork +=
      ((b.air
        ? 0
        : clamp(Math.atan((2.48 * yaw) / Math.max(11, Math.abs(rolling))) - b.slip * 0.48, -0.31, 0.31)) -
        this.fork) *
      rate
    const tuck = (b.air ? 0.055 : 0.062 * clamp((speed - 19) / 16) + 0.073 * torque) - 0.048 * this.brake
    this.tuck += (tuck - this.tuck) * (reset ? 1 : 1 - Math.exp(-dt * 8))
    this.look += ((b.air ? 0.09 : 0.29) * b.turn - this.look) * rate
    const distance = this.delta.subVectors(b.p, this.previous).dot(b.d)
    if (reset) {
      this.spin = this.travel = this.velocity = this.pitch = 0
    } else {
      if (Math.abs(distance) < 9) this.spin = (this.spin - distance / 0.624) % (Math.PI * 2)
      if (this.airborne && !b.air) this.velocity = -Math.min(2.9, 0.7 + b.impact * 0.23)
    }
    this.previous.copy(b.p)
    this.airborne = b.air
    const load = b.air ? 0.026 : -0.025 * this.brake - 0.018 * Math.abs(bank)
    // An underdamped spring absorbs landing energy, with bounded substeps
    // so a missed browser frame cannot kick the rider off the saddle.
    for (let remaining = Math.min(dt, 0.1); remaining > 0;) {
      const step = Math.min(remaining, 1 / 120)
      this.velocity += ((load - this.travel) * 530 - 23 * this.velocity) * step
      this.travel = clamp(this.travel + this.velocity * step, -0.11, 0.042)
      remaining -= step
    }
    this.pitch += ((b.air ? 0 : 0.02 * torque - 0.032 * this.brake) - this.pitch) * rate
  }
}
