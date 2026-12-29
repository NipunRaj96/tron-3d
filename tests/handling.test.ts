import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bounce,
  Bike,
  Game,
  Key,
  move,
  moveFlat,
  MAX_SPEED,
  PARK_LIMIT,
  rideSpeed,
  thrust,
} from '../src/sim.ts'
import { deathMove } from '../src/death.ts'
import { drive, shove } from '../src/sumo.ts'
import { Prediction, snapshot } from '../src/network.ts'
import { Suspension } from '../src/motion.ts'
import { cycle, pose, setDetail } from '../src/cycle.ts'
import { Replay } from '../src/replay.ts'
import { RoundTrips } from '../src/performance.ts'
test('Boost builds then fades. Sustained cornering uses grip and the rear recovers on a straight', () => {
  assert.equal(thrust(0), 0)
  assert.ok(thrust(48) < thrust(45) && thrust(45) < thrust(39) && thrust(1) < thrust(6))
  const b = new Bike(0, 2)
  b.speed = 34
  b.p.set(0, -14, 0)
  for (let i = 0; i < 36; i++) move(b, Key.gas | Key.left)
  assert.ok(b.speed < 34 && b.slip < -0.04)
  assert.ok(Math.abs(b.d.dot(b.n)) < 0.001)
  for (let i = 0; i < 40; i++) move(b, Key.gas)
  assert.ok(Math.abs(b.slip) < 0.001)
  assert.ok(rideSpeed(b) >= 33)
})
test('Touchdown absorbs vertical energy and chassis settles without altering traction', () => {
  function land(vy: number) {
    const b = new Bike(0, 2),
      motion = new Suspension()
    b.p.set(-140, 0.05, 0)
    b.v.set(30, -vy, 0)
    b.air = true
    motion.update(b, false, 0.016, true)
    move(b, 0)
    assert.ok(!b.air)
    motion.update(b, false, 0.035, false)
    assert.ok(motion.travel < 0)
    const y = motion.travel
    for (let i = 0; i < 70; i++) motion.update(b, false, 1 / 60, false)
    assert.ok(Math.abs(motion.travel) < 0.001)
    return { y, speed: b.speed }
  }
  const light = land(5),
    hard = land(31)
  assert.ok(hard.y < light.y && hard.speed < light.speed)
})
test('The local bike retains wheel, steering and helmet joints at both detail levels', () => {
  const b = new Bike(0, 2),
    rig = new Suspension()
  const model = cycle(0, true, false, true)
  assert.equal(model.children.length, 5)
  assert.equal(cycle(1, false).children.length, 2)
  rig.update(b, false, 1 / 60, true)
  b.speed = 27
  b.keys = Key.right | Key.brake
  for (let i = 0; i < 14; i++) {
    move(b, b.keys)
    rig.update(b, false, 1 / 60, false)
  }
  assert.ok(rig.brake > 0.8 && rig.lean > 0 && rig.pitch < 0 && rig.spin !== 0)
  for (const high of [true, false, true]) {
    setDetail(model, high)
    pose(model, rig, false, 0)
    model.updateMatrixWorld()
    model.traverse((node) => assert.ok(node.matrixWorld.elements.every(Number.isFinite)))
    assert.equal(model.children[3].rotation.z, rig.spin)
    assert.ok(model.children[3].rotation.y < 0 && model.children[4].rotation.y < 0)
  }
  pose(model, rig, true, 0)
  assert.ok(!model.children[1].visible && !model.children[4].visible)
})
test('Replay preserves braking input and slip for chassis animation', () => {
  const g = new Game(2, false),
    r = new Replay(2)
  g.status = 'race'
  g.bikes[0].speed = 27
  g.bikes[0].keys = Key.left | Key.brake
  for (let i = 0; i < 35; i++) {
    g.step()
    r.record(g)
  }
  const b = r.read(16).bikes[0]
  assert.equal(b.keys, Key.left | Key.brake)
  assert.ok(b.slip < 0)
})
test('Network summary ignores invalid times and bounds long sessions', () => {
  const stats = new RoundTrips()
  for (const v of [-1, NaN, 2, 1, 7, 8]) stats.add(v)
  assert.deepEqual(stats.report(), { samples: 4, medianMs: 2, p95Ms: 8, maxMs: 8 })
  for (let i = 0; i < 5000; i++) stats.add(1)
  assert.equal(stats.report()?.samples, 4096)
  assert.equal(stats.report()?.maxMs, 1)
})

test('Hands off holds the starting grid at rest in each riding mode', () => {
  for (const g of [
    new Game(1),
    new Game(4, false),
    new Game(4, false, true),
    new Game(4, false, false, 2),
    ...(['ctf', 'race', 'death', 'parkour', 'blade'] as const).map(
      (kind) => new Game(4, false, false, 0, 17, kind),
    ),
  ]) {
    const start = g.bikes.map((b) => b.p.clone())
    for (let i = 0; i < 240; i++) g.step()
    assert.equal(g.tick, 90)
    for (const b of g.bikes) {
      assert.equal(rideSpeed(b), 0)
      assert.equal(b.p.distanceTo(start[b.id]), 0)
      assert.ok(b.alive)
    }
  }
})

test('A true 250 km/h straight-line limit, quicker on boost, holds through launch and contact', () => {
  const top = 250 / 3.6
  assert.equal(MAX_SPEED, top)
  for (const run of [moveFlat, deathMove, drive]) {
    function time(boost: boolean) {
      const b = new Bike(0, 2)
      if (run === deathMove) b.p.set(0, 0, 5)
      for (let i = 0; i < 260; i++) {
        run(b, Key.gas | (boost ? Key.boost : 0))
        const distance = b.old.distanceTo(b.p)
        assert.ok(distance <= top / 60 + 1e-6)
        if (b.speed >= top - 1e-6) {
          run(b, Key.gas | Key.boost)
          assert.ok(Math.abs(b.old.distanceTo(b.p) * 60 - top) < 1e-6)
          return i
        }
      }
      assert.fail('top speed not reached on a long straight')
    }
    assert.ok(time(true) < time(false))
  }
  const a = new Bike(0, 2),
    b = new Bike(1, 2)
  a.p.set(-2, 0, 0)
  b.p.set(1, 0, 0)
  a.v.set(top, 0, 0)
  b.v.set(-top, 0, 0)
  a.boost = 25
  shove(a, b, 92)
  assert.ok(b.v.length() <= top + 1e-6 && b.v.x > 0)
  a.air = true
  a.p.set(0, 120, 0)
  a.v.set(top, -10, 0)
  for (let i = 0; i < 60; i++) {
    move(a, Key.boost | Key.gas)
    assert.ok(a.v.length() <= top + 1e-6)
  }
})

test('Coasting and braking reach rest, with no idle ribbon or self-hit on restart', () => {
  for (const input of [0, Key.brake, Key.gas | Key.brake]) {
    const g = new Game(1)
    g.status = 'race'
    const b = g.bikes[0]
    b.keys = Key.gas
    for (let i = 0; i < 40; i++) g.step()
    assert.ok(b.speed > 15)
    b.keys = input
    let ticks = 0
    while (b.speed && ticks++ < 160) g.step()
    assert.equal(b.speed, 0)
    assert.ok(input ? ticks < 30 : ticks > 60)
    const p = b.p.clone(),
      points = b.trail.length
    for (let i = 0; i < 45; i++) g.step()
    assert.equal(b.trail.length, points)
    assert.deepEqual(b.p, p)
    b.keys = Key.gas | Key.right
    for (let i = 0; i < 30; i++) g.step()
    assert.ok(b.alive && b.speed > 10 && g.crashes.length === 0)
  }
})

test('Brake steering slides the rear tyre, countersteer catches it and the bike regains grip', () => {
  for (const run of [moveFlat, deathMove, drive]) {
    const b = new Bike(0, 2)
    b.p.set(0, 0, 1)
    b.speed = 52
    b.v.set(52, 0, 0)
    for (let i = 0; i < 18; i++) run(b, Key.brake | Key.right)
    const rolling = b.p.clone().sub(b.old).normalize()
    assert.ok(b.slip > 0.38 && b.slip < 0.6)
    assert.ok(rolling.dot(b.d) < 0.95 && rolling.dot(b.d) > 0.8)
    for (let i = 0; i < 10; i++) run(b, Key.left | Key.gas)
    assert.ok(Math.abs(b.slip) < 0.14)
    for (let i = 0; i < 45; i++) run(b, Key.gas)
    assert.ok(Math.abs(b.slip) < 0.001)
  }
})

// Put two bikes on a flat deck and let them collide under the match rules.
function collide(a: [number, number, number, number], b: [number, number, number, number]) {
  const bikes = [a, b].map(([x, z, heading, speed], id) => {
    const bike = new Bike(id, 2)
    bike.p.set(x, 0, z)
    bike.old.copy(bike.p)
    bike.d.set(Math.cos(heading), 0, Math.sin(heading))
    bike.speed = speed
    return bike
  })
  const start = bikes.map((bike) => bike.d.clone())
  const step = (keys = [0, 0]) => {
    bikes.forEach((bike, i) => moveFlat(bike, keys[i]))
    bounce(bikes[0], bikes[1])
  }
  for (let i = 0; i < 90 && !bikes[0].impact; i++) step()
  assert.ok(bikes[0].impact, 'the bikes must meet')
  return { a: bikes[0], b: bikes[1], start, step }
}
test('A faster bike shoves a slower one along and never springs back', () => {
  for (const [slow, fast] of [
    [0, 50],
    [15, 30],
    [20, 69],
  ]) {
    const { a, b, start } = collide([-12, 0, 0, fast], [0, 0, 0, slow])
    assert.ok(a.speed > 0 && a.speed < fast * 0.85)
    assert.ok(b.speed > slow && b.speed >= a.speed && b.speed < fast)
    // Shared momentum. Neither bike gains energy or turns around.
    assert.ok(a.speed ** 2 + b.speed ** 2 < fast ** 2 + slow ** 2)
    assert.ok(a.d.dot(start[0]) > 0.99 && b.d.dot(start[1]) > 0.99)
  }
})
test('A side hit skids the victim until its tyres grip, and an uneven head-on drives it backwards', () => {
  const side = collide([-12, 0, 0, 50], [0, 0, Math.PI / 2, 0])
  assert.ok(side.b.push.x > 15 && side.b.speed < 1 && side.a.speed > 15)
  for (let i = 0; i < 60; i++) side.step()
  assert.equal(side.b.push.length(), 0)
  assert.ok(side.b.p.x > 3 && side.b.p.x < 16)
  assert.ok(side.b.d.z > 0.98)

  const front = collide([-20, 0.2, 0, 55], [6, 0, Math.PI, 15])
  assert.equal(front.b.speed, 0)
  assert.ok(front.b.push.x > 5 && front.a.speed > 5 && front.a.d.x > 0.9)
  // Both riders keep the throttle open. They must work past each other.
  for (let i = 0; i < 200; i++) front.step([Key.gas, Key.gas])
  assert.ok(front.a.p.x > front.b.p.x + 10)
})
test('Contact at any angle and speed keeps headings steady and moves within reach', () => {
  for (let i = 0; i < 400; i++) {
    const a = new Bike(0, 2),
      b = new Bike(1, 2)
    const r = (n: number) => Math.abs(Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1
    a.p.set(-r(1) * 2.5, 0, r(2) * 2.4 - 1.2)
    b.p.set(0, 0, 0)
    for (const [bike, n] of [
      [a, 3],
      [b, 5],
    ] as const) {
      bike.d.set(Math.cos(r(n) * 7), 0, Math.sin(r(n) * 7))
      bike.speed = r(n + 1) * MAX_SPEED
      bike.old.copy(bike.p).addScaledVector(bike.d, -bike.speed / 60)
    }
    for (let tick = 0; tick < 90; tick++) {
      const before = [a, b].map((bike) => ({ p: bike.p.clone(), d: bike.d.clone() }))
      moveFlat(a, Key.gas)
      moveFlat(b, 0)
      bounce(a, b)
      ;[a, b].forEach((bike, k) => {
        assert.ok(bike.p.distanceTo(before[k].p) < (MAX_SPEED + 30) / 60 + 0.2)
        assert.ok(bike.d.dot(before[k].d) > 0.95 && bike.speed <= MAX_SPEED && bike.push.length() < 30.001)
      })
    }
  }
})
test('Parking for eight seconds ends a stalemate in trail combat but not elsewhere', () => {
  const g = new Game(2, false, true)
  g.status = 'race'
  for (let i = 0; i < PARK_LIMIT - 1; i++) g.step()
  assert.ok(g.bikes.every((b) => b.alive && b.lives === 3))
  g.bikes[0].keys = Key.gas
  g.step()
  g.step()
  assert.ok(!g.bikes[1].alive && g.bikes[1].lives === 2 && g.crashes[0].owner === -3)
  for (const calm of [new Game(1), new Game(2, false, false, 0, 1, 'ctf')]) {
    calm.status = 'race'
    for (let i = 0; i < PARK_LIMIT * 2; i++) calm.step()
    assert.ok(calm.bikes.every((b) => b.alive))
  }
})
test('A bike that stops high on the bank rolls back down to the deck', () => {
  for (const keys of [0, Key.brake]) {
    const g = new Game(1)
    g.status = 'race'
    const b = g.bikes[0]
    b.keys = Key.gas
    for (let i = 0; i < 400 && b.p.y < 24; i++) g.step()
    assert.ok(b.p.y >= 24)
    b.keys = keys
    for (let i = 0; i < 1200 && b.p.y > 4 && b.alive; i++) g.step()
    assert.ok(b.p.y <= 4)
  }
})
test('Drifting along the circuit wall costs one brush, not all the speed', () => {
  const b = new Bike(0, 2)
  b.p.set(160.9, 0, 0)
  b.d.set(0.05, 0, 1).normalize()
  b.speed = 45
  b.turn = 1
  b.slip = 0.25
  for (let i = 0; i < 12; i++) move(b, Key.brake | Key.right, true)
  assert.ok(b.speed > 30)
})
test('Bots keep a steady line, clear the first crusher and catch a rider who never slows down', () => {
  let early = 0
  for (let seed = 0; seed < 8; seed++) {
    const g = new Game(8, true, false, 0, seed, 'parkour', 'magma')
    g.bikes[0].bot = true
    g.status = 'race'
    for (let i = 0; i < 180; i++) g.step()
    early += g.crashes.length
  }
  assert.ok(early <= 8, early + ' crashes in the first three seconds')
  for (const kind of ['death', 'parkour'] as const) {
    const g = new Game(4, true, false, 0, 3, kind)
    g.status = 'race'
    const last = [0, 0, 0, 0]
    let flips = 0
    for (let i = 0; i < 900; i++) {
      g.step()
      for (const b of g.bikes) {
        const steer = b.keys & 12
        if (steer && last[b.id] && steer !== last[b.id]) flips++
        if (steer) last[b.id] = steer
      }
    }
    assert.ok(flips / 3 / 15 < 1.8, kind + ' ' + flips / 45)
  }
  const chase = new Game(4, true, true)
  chase.skill = 0
  chase.status = 'race'
  for (let i = 0; i < 60 * 240 && chase.status === 'race'; i++) {
    chase.bikes[0].keys = Key.gas | (i % 180 < 20 ? Key.left : 0)
    chase.step()
  }
  assert.notEqual(chase.status, 'race')
})
test('With 160 ms of lag, a rider sees a brake at once and it is never taken back', () => {
  const g = new Game(2, false, false, 0, 1, 'race')
  g.status = 'race'
  g.bikes[0].speed = 40
  const client = new Game(2, false, false, 0, 1, 'race')
  const predict = new Prediction(2, false, 0, 'race')
  const down: { at: number; data: string }[] = [],
    up: { at: number; keys: number }[] = []
  const rtt = 160
  let speeds: number[] = [],
    held = Key.gas as number
  for (let tick = 0; tick < 150; tick++) {
    const now = 1000 + (tick * 1000) / 60
    const keys = tick < 90 ? Key.gas : Key.brake
    if (keys !== held || !tick) up.push({ at: now + rtt / 2, keys })
    held = keys
    while (up[0]?.at <= now) g.bikes[0].keys = up.shift()!.keys
    g.step()
    if (tick % 3 === 0) down.push({ at: now + rtt / 2, data: JSON.stringify(snapshot(g, 0)) })
    while (down[0]?.at <= now) predict.sync(JSON.parse(down.shift()!.data), now)
    predict.update(client, 0, keys, 1 / 60, rtt, now)
    if (tick >= 90) speeds.push(client.bikes[0].speed)
  }
  assert.ok(speeds[0] - speeds[4] > 1.5)
  for (let i = 1; i < speeds.length; i++) assert.ok(speeds[i] <= speeds[i - 1] + 0.75, i + ': ' + speeds[i])
})
test('Steering needs rolling wheels. A stalled bike never spins on the spot and cornering at speed is untouched', () => {
  for (const run of [moveFlat, deathMove, drive]) {
    const parked = new Bike(0, 2)
    parked.p.set(0, 0, 5)
    const heading = parked.d.clone()
    for (let i = 0; i < 90; i++) run(parked, Key.left)
    assert.ok(parked.d.angleTo(heading) < 1e-6 && parked.speed === 0)
  }
  // Half a turn from 30 m/s with the throttle closed still takes about 1.2 s.
  for (const run of [moveFlat, drive]) {
    const b = new Bike(0, 2)
    b.p.set(0, 0, 0)
    b.speed = 30
    b.v.copy(b.d).multiplyScalar(30)
    let turned = 0
    for (let i = 0; i < 75; i++) {
      const before = b.d.clone()
      run(b, Key.left)
      turned += b.d.angleTo(before)
    }
    assert.ok(turned > 2.9 && turned < 3.8)
  }
  // Backing up with the bars to the left swings the nose to the right.
  const sumo = new Bike(0, 2)
  sumo.p.set(0, 0, 0)
  for (let i = 0; i < 60; i++) drive(sumo, Key.brake | Key.left)
  assert.ok(sumo.v.dot(sumo.d) < -5 && sumo.d.z > 0.1)
})
