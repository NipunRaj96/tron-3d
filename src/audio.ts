import { localStorage } from './preferences.ts'

// Original engine and impact sound effects, generated only during play.
let ctx: AudioContext | undefined, engine: OscillatorNode, gain: GainNode
let whine: OscillatorNode, thrust: GainNode, wind: GainNode, filter: BiquadFilterNode, noiseBuffer: AudioBuffer
let wasAir = false
export let enabled = localStorage.sound !== 'off'
export function unlock() {
  if (!enabled || !window.AudioContext) return
  if (!ctx) {
    ctx = new AudioContext()
    engine = ctx.createOscillator()
    gain = ctx.createGain()
    engine.type = 'triangle'
    engine.connect(gain)
    gain.connect(ctx.destination)
    gain.gain.value = 0
    engine.start()
    // Smooth electric whine and a filtered air loop use a fixed number of audio nodes.
    whine = ctx.createOscillator()
    thrust = ctx.createGain()
    whine.type = 'sine'
    thrust.gain.value = 0
    whine.connect(thrust).connect(ctx.destination)
    whine.start()
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const samples = noiseBuffer.getChannelData(0)
    for (let i = 1; i < samples.length; i++) samples[i] = 0.84 * samples[i - 1] + 0.35 * (Math.random() - 0.5)
    const air = ctx.createBufferSource()
    air.buffer = noiseBuffer
    air.loop = true
    filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = 0.56
    wind = ctx.createGain()
    wind.gain.value = 0
    air.connect(filter).connect(wind).connect(ctx.destination)
    air.start()
  }
  void ctx.resume()
}
export function toggle() {
  enabled = !enabled
  localStorage.sound = enabled ? 'on' : 'off'
  if (enabled) unlock()
  else motor(0)
}
export function motor(speed: number, air = false, boost = false, slip = 0) {
  if (!ctx) return
  const running = speed && enabled
  if (wasAir && !air && running) fx(140, 36, 0.19)
  wasAir = air
  const t = ctx.currentTime
  engine.frequency.setTargetAtTime(33 + speed * 2.2, t, 0.072)
  gain.gain.setTargetAtTime(running ? (air ? 0.014 : 0.039) : 0, t, 0.06)
  whine.frequency.setTargetAtTime(64 + speed * 6.33 + (boost ? 37 : 0), t, 0.086)
  thrust.gain.setTargetAtTime(running ? (boost ? 0.019 : 0.008) : 0, t, 0.06)
  const rush = Math.min(1, speed / (250 / 3.6)) ** 2
  const skid = air ? 0 : Math.min(1, Math.abs(slip) * 2) * Math.min(1, speed / 19)
  filter.frequency.setTargetAtTime(270 + speed * 10 + 770 * rush + 1200 * skid, t, 0.068)
  wind.gain.setTargetAtTime(
    running
      ? Math.min(0.19, speed * 0.00095 + 0.068 * rush + 0.07 * skid + (air ? 0.032 : 0) + (boost ? 0.026 : 0))
      : 0,
    t,
    0.073,
  )
}
export function fx(start: number, end: number, duration = 0.16, noise = false) {
  if (!enabled || !ctx) return
  const g = ctx.createGain(),
    t = ctx.currentTime
  if (noise) {
    const a = ctx.createBufferSource()
    a.buffer = noiseBuffer
    a.connect(g)
    a.start(t, Math.random() * 0.7, duration)
  } else {
    const a = ctx.createOscillator()
    a.type = 'sine'
    a.frequency.value = start
    a.frequency.exponentialRampToValueAtTime(end, t + duration)
    a.connect(g)
    a.start()
    a.stop(t + duration)
  }
  g.gain.value = noise ? 0.33 : 0.105
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  g.connect(ctx.destination)
}
