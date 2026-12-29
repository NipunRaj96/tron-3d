import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game, Key } from '../src/sim.ts'
import { SUMO_TEST_SEED, Resolution, MIN_SCALE, pacing } from '../src/performance.ts'
import { snapshot, Prediction, type Frame } from '../src/network.ts'
import { threat } from '../src/sumo.ts'

test('warning tracks closing opponents and rejects friends, receding riders and near misses', () => {
  const g = new Game(4, false, false, 2, 3)
  const [a, b, c] = g.bikes
  a.p.set(0, 0, 0)
  a.v.set(10, 0, 0)
  b.p.set(-14, 0, 0)
  b.v.set(30, 0, 0)
  assert.ok(threat(a, b) > 0)
  const early = threat(a, b)
  b.p.x = -6
  assert.ok(threat(a, b) > early)
  c.p.copy(b.p)
  c.v.copy(b.v)
  assert.equal(threat(a, c), 0)
  b.p.z = 5
  assert.equal(threat(a, b), 0)
  b.p.z = 0
  b.v.x = 5
  assert.equal(threat(a, b), 0)
  b.v.x = 30
  b.alive = false
  assert.equal(threat(a, b), 0)
})

test('adaptive tier resists an isolated gap, sheds sustained load, waits to recover and respects bounds', () => {
  const r = new Resolution()
  const base = r.scale
  assert.equal(r.observe(18, 16.7), false)
  assert.equal(r.scale, base)
  assert.equal(r.observe(25, 33), true)
  const lowered = r.scale
  assert.ok(lowered < base)
  for (let i = 0; i < 13; i++) r.observe(16.6, 16.7)
  assert.equal(r.scale, lowered)
  for (let i = 0; i < 90; i++) r.observe(16.7, 16.8)
  assert.equal(r.scale, 1)
  // A GPU whose cost follows the pixel count settles on budget in a few seconds.
  const weak = new Resolution()
  let ms = 0
  for (let i = 0; i < 6; i++) weak.observe((ms = Math.max(16.7, 70 * weak.scale ** 2)), ms + 1)
  assert.ok(ms < 17 && weak.scale >= MIN_SCALE && weak.scale < 0.55)
  assert.equal(new Resolution(weak.scale).scale, weak.scale)
  for (const bad of [NaN, 0, 0.1, 7]) assert.equal(new Resolution(bad).scale, 0.86)
  // A 30 Hz or 50 Hz display gains nothing from a blurrier picture.
  for (const fixed of [33.3, 20]) {
    const slow = new Resolution()
    for (let i = 0; i < 20; i++) slow.observe(fixed, fixed)
    assert.ok(slow.capped)
    assert.equal(slow.scale, 0.65)
  }
})
test('frame graph uses elapsed time and retains single-frame spikes', () => {
  const data = pacing([10, 10, 30, 10, 10, 10, 10, 10], 2)
  assert.ok(Math.abs(data[0].mean - 50 / 3) < 0.0001)
  assert.equal(data[0].worst, 30)
  assert.deepEqual(data[1], { mean: 10, worst: 10 })
})
test('Sumo benchmark covers close approaches, impacts, one timeout and relocation', () => {
  const g = new Game(8, true, false, 4, SUMO_TEST_SEED)
  g.bikes[0].bot = true
  g.status = 'race'
  let contacts = 0,
    warnings = 0
  for (let i = 0; i < 1800; i++) {
    const b = g.bikes[0],
      impact = b.impact
    g.step()
    if (impact < b.impact) contacts++
    if (g.bikes.some((o) => threat(b, o))) warnings++
  }
  assert.ok(contacts > 10 && warnings > 60)
  assert.equal(g.sumo?.index, 1)
  assert.ok(g.bikes[0].alive)
  assert.equal(g.bikes.filter((b) => b.alive).length, 7)
})
test('Sumo client solves paired contact together, without contaminating authoritative positions or trails', () => {
  const g = new Game(2, false, false, 2, 10),
    [a, b] = g.bikes
  g.status = 'race'
  a.p.set(-3, 0, 0)
  b.p.set(3, 0, 0)
  a.v.set(33, 0, 0)
  b.v.set(-33, 0, 0)
  a.keys = b.keys = Key.gas
  const client = new Game(2, false, false, 2, 10)
  const predictor = new Prediction(2, false, 2)
  predictor.sync(snapshot(g, 0), 100)
  predictor.update(client, 0, Key.gas, 1 / 60, 100, 100)
  assert.equal(predictor.displayTick, 3)
  for (let i = 0; i < 4; i++) g.step()
  for (const rider of g.bikes) {
    const front = client.bikes[rider.id],
      server = predictor.base.bikes[rider.id]
    assert.ok(rider.p.distanceTo(front.p) < 1e-5)
    assert.ok(rider.v.distanceTo(front.v) < 1e-5)
    assert.equal(Math.abs(server.p.x), 3)
    assert.equal(server.trail.length, 0)
    assert.equal(server.impact, 0)
  }
})
test('delayed and batched snapshots keep a monotonic Sumo clock, stop at zero and converge on the server verdict', () => {
  const g = new Game(8, true, false, 4, SUMO_TEST_SEED)
  g.bikes[0].bot = true
  g.status = 'race'
  const frames: Frame[] = []
  for (let i = 1; i <= 1230; i++) {
    g.step()
    if (i % 3 === 0) frames.push(JSON.parse(JSON.stringify(snapshot(g, i - 3))))
  }
  for (const baseDelay of [3, 6, 12]) {
    const prediction = new Prediction(8, false, 4),
      live = new Game(8, false, false, 4, 0)
    const lag = [0, 1, 2, 4, 3, 1, 0, 0, 5]
    let j = 0,
      prior = 0,
      waited = false
    for (let now = 1; now < 1300; now++) {
      while (j < frames.length && frames[j].tick + baseDelay + lag[j % lag.length] <= now) {
        prediction.sync(frames[j++], (now * 1000) / 60)
      }
      if (!j) continue
      prediction.update(live, 0, 0, 1 / 60, (baseDelay * 2000) / 60, (now * 1000) / 60)
      assert.ok(prediction.displayTick >= prior)
      prior = prediction.displayTick
      assert.ok(prior >= live.tick && prior <= live.tick + 12)
      if (live.tick < 1200) {
        assert.equal(live.sumo?.index, 0)
        assert.ok(live.bikes.every((b) => b.alive))
        assert.ok(prior <= 1200)
        if (prior === 1200) waited = true
      }
    }
    assert.ok(waited)
    assert.deepEqual(live.sumo, g.sumo)
    assert.deepEqual(live.stats, g.stats)
    assert.deepEqual(live.crashes, g.crashes)
    assert.deepEqual(
      live.bikes.map((b) => [b.alive, b.trail.map((t) => t.t)]),
      g.bikes.map((b) => [b.alive, b.trail.map((t) => t.t)]),
    )
  }
})
