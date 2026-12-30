import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Trial, summary, TEST_SEED, trialKeys } from '../src/performance.ts'
import {
  DROP,
  LIP,
  ASPECT,
  Bike,
  Game,
  hits,
  move,
  surface,
  Key,
  LIFE,
  BANK,
  SPAWN,
  FLOOR,
} from '../src/sim.ts'
import { snapshot, receive } from '../src/network.ts'

test('swept hit honours owner, rival, teammate, clearance and four-second expiry', () => {
  const player = new Bike(0, 4),
    rival = new Bike(1, 4),
    friend = new Bike(2, 4)
  player.old.set(-0.81, 0, 0)
  player.p.set(0.81, 0, 0)
  const trail = [
    { p: new V(0, 0, -1), n: new V(0, 1, 0), t: 0 },
    { p: new V(0, 0, 1), n: new V(0, 1, 0), t: 2 },
  ]
  player.trail = rival.trail = friend.trail = trail
  assert.equal(hits(player, player, 1), false)
  assert.equal(hits(player, player, 40), true)
  assert.equal(hits(player, rival, LIFE - 1), true)
  assert.equal(hits(player, friend, 40), false)
  assert.equal(hits(player, rival, LIFE), false)
  player.old.z = player.p.z = 1.5
  assert.equal(hits(player, rival, 40), false)
  player.old.z = player.p.z = 0
  trail.forEach((p) => (p.p.y = 3))
  assert.equal(hits(player, rival, 40), false)
})
test('boost lasts 48 ticks with a 300-tick recharge, no flat-ground jump', () => {
  const b = new Bike(0, 2)
  for (let i = 0; i < 48; i++) {
    move(b, Key.boost)
    assert.ok(b.boost)
    assert.equal(b.air, false)
  }
  move(b, Key.boost)
  assert.equal(b.boost, 0)
  assert.equal(b.cooldown, 300)
})
test('both normal and boosted wall climbs take off and land', () => {
  for (const boost of [false, true]) {
    const b = new Bike(0, 2)
    let airborne = false,
      landed = false
    for (let i = 0; i < 1100; i++) {
      move(b, Key.gas | (boost && b.p.y >= BANK * 0.35 ? Key.boost : 0))
      if (!b.air) assert.ok(Math.abs(surface(b.p, new V())) < 1e-4)
      if (airborne && !b.air) {
        landed = true
        break
      }
      if (!airborne && b.air) assert.ok(boost ? b.p.y < BANK * 0.41 : b.p.y > BANK * 0.8)
      if (b.air) airborne = true
    }
    assert.ok(landed)
  }
})
test('riders who meet head on slide past each other without crossing their own line', () => {
  const g = new Game(2, false)
  g.bikes.forEach((b) => {
    b.speed = 24
    b.keys = Key.gas
    b.p.set(b.team ? 44 : -44, -DROP, 0)
  })
  for (let i = 0; i < 310; i++) g.step()
  assert.ok(g.bikes[0].p.x > g.bikes[1].p.x + 20)
  assert.ok(g.bikes[0].d.x > 0.5 && g.bikes[1].d.x < -0.5)
  assert.ok(g.bikes.every((b) => b.alive))
})
test('compressed state deltas retain the same surviving trail timestamps and winner', () => {
  const g = new Game(8),
    client = new Game(8, false)
  g.bikes[0].keys = 1
  let last = 0
  for (let i = 0; i < 12000 && g.status !== 'over'; i++) {
    g.step()
    if (g.tick < last) last = 0
    if (i % 3 === 0 || String(g.status) === 'over') {
      receive(client, JSON.parse(JSON.stringify(snapshot(g, last))))
      last = g.tick
      g.bikes.forEach((b, j) => {
        const other = client.bikes[j]
        assert.ok(b.p.distanceTo(other.p) < 0.001)
        assert.equal(b.alive, other.alive)
        assert.deepEqual(
          b.trail.map((pt) => pt.t),
          other.trail.map((pt) => pt.t),
        )
      })
    }
  }
  assert.equal(client.status, 'over')
  assert.equal(g.winner, client.winner)
  assert.ok(client.score.includes(3))
})
test('a simultaneous final hit draws the round', () => {
  const g = new Game(2, false)
  g.status = 'race'
  g.tick = 100
  for (const b of g.bikes)
    b.trail = [-1, 1].map((z, i) => ({ p: b.p.clone().add(new V(0, 0, z)), n: new V(0, 1, 0), t: i }))
  g.step()
  assert.equal(g.winner, -1)
  assert.deepEqual(g.score, [0, 0])
  assert.equal(g.status, 'end')
})

test('all eight grid slots are on the flat and teams have room to approach', () => {
  const g = new Game(8, false)
  for (const b of g.bikes) {
    assert.ok(b.p.length() < FLOOR)
    assert.equal(Math.abs(b.p.x), SPAWN)
    b.keys = Key.gas | Key.boost
  }
  for (let i = 0; i < 150 + 180; i++) g.step()
  assert.equal(g.tick, 180)
  assert.ok(g.bikes.every((b) => b.alive && Math.abs(b.p.x) > 15))
})

test('three lives, protected returns, no trail bridge and last-life loss', () => {
  const g = new Game(2, false, true),
    client = new Game(2, false, true)
  g.status = 'race'
  const [b, rival] = g.bikes
  g.tick = 100
  let last = g.tick
  const step = () => {
    g.step()
    receive(client, snapshot(g, last))
    last = g.tick
    const copy = client.bikes[0]
    assert.deepEqual(
      [copy.lives, copy.respawn, copy.phase, copy.trail.length],
      [b.lives, b.respawn, b.phase, b.trail.length],
    )
  }
  for (let left = 2; left >= 0; left--) {
    b.trail = [-1, 1].map((z, i) => ({
      p: b.p.clone().add(new V(0, 0, z)),
      n: new V(0, 1, 0),
      t: g.tick - 40 + i,
    }))
    client.bikes[0].trail = [...b.trail]
    step()
    assert.equal(b.lives, left)
    assert.equal(b.alive, false)
    if (!left) break
    assert.equal(g.status, 'race')
    for (let i = 0; i < 180; i++) step()
    assert.ok(b.alive && b.phase === 60)
    assert.ok(b.p.distanceTo(rival.p) > 60)
    assert.ok(b.trail.length > 0)
    for (let i = 0; i < 60; i++) step()
    assert.equal(b.phase, 0)
    assert.ok(b.trail.length <= 1)
    step()
    assert.ok(b.trail.every((pt) => pt.p.distanceTo(b.p) < 3))
    for (let i = 0; i < 10; i++) step()
    b.trail.length = 0
    client.bikes[0].trail.length = 0
  }
  assert.equal(g.winner, 1)
  assert.equal(g.status, 'end')
  for (let i = 0; i < 140; i++) step()
  assert.equal(client.status, 'over')
})

test('double knockout with lives left allows both riders to return', () => {
  const g = new Game(2, false, true)
  g.status = 'race'
  g.tick = 100
  for (const b of g.bikes)
    b.trail = [-1, 1].map((z, i) => ({ p: b.p.clone().add(new V(0, 0, z)), n: new V(0, 1, 0), t: i }))
  g.step()
  assert.ok(g.bikes.every((b) => !b.alive && b.lives === 2))
  assert.equal(g.status, 'race')
  for (let i = 0; i < 180; i++) g.step()
  assert.ok(g.bikes.every((b) => b.alive && b.phase))
})

test('frame measurements retain missed frames and use the slowest one percent', () => {
  const result = summary([...Array(198).fill(16), 40, 60])
  assert.equal(result.low, 20)
  assert.equal(result.long, 2)
  assert.equal(result.p95, 16)
  assert.ok(result.average < 62)
})
test('both basin approaches reach the deck and climb out cleanly', () => {
  for (const axis of ['x', 'z'] as const) {
    const b = new Bike(0, 2)
    b.p.set(0, 0, 0)
    b.d.set(0, 0, 0)
    b.d[axis] = 1
    const radius = axis === 'x' ? LIP : LIP / ASPECT
    b.p[axis] = -radius - 2
    let lowest = 0,
      down = 0,
      gradient = 0
    for (let i = 0; i < 500 && b.p[axis] < radius; i++) {
      const n = b.n.clone()
      move(b, Key.gas)
      assert.ok(!b.air && Math.abs(surface(b.p, new V())) < 0.001)
      assert.ok(n.dot(b.n) > 0.998)
      lowest = Math.min(lowest, b.p.y)
      down = Math.max(down, b.speed)
      gradient = Math.max(gradient, Math.abs(b.d.y))
    }
    assert.ok(down > 34.5 && gradient > 0.3)
    assert.equal(lowest, -DROP)
    assert.ok(Math.abs(b.p.y) < 0.001 && b.p[axis] >= radius)
  }
})
test('braking on a wall stops the rider without launching or creeping', () => {
  const b = new Bike(0, 1)
  let high = 0
  for (let i = 0; i < 700; i++) {
    move(b, high < 4 ? Key.gas : Key.brake)
    high = Math.max(high, b.p.y)
    assert.ok(!b.air)
  }
  assert.ok(high > 12 && b.speed === 0)
  const stopped = b.p.clone()
  for (let i = 0; i < 180; i++) move(b, 0)
  assert.deepEqual(b.p, stopped)
})
test('the benchmark includes wall launches and live eight-rider play', () => {
  const g = new Game(8, true, true, 0, TEST_SEED)
  g.status = 'race'
  let air = false,
    loss = false
  for (let t = 0; t < 1800; t++) {
    g.bikes[0].keys = trialKeys(g.tick)
    g.step()
    air ||= g.bikes[0].air
    loss ||= g.bikes.some((b) => b.lives < 3)
  }
  assert.ok(air && loss && g.tick === 1800 && g.stats[0].wall > 0 && g.stats[0].flight > 90)
})

test('boosting up the ramp clears an active trail, pitching up adds airtime', () => {
  const durations: number[] = []
  for (const trim of [Key.gas, Key.brake]) {
    const b = new Bike(0, 1),
      rival = new Bike(1, 2)
    b.p.set(32, -DROP, 0)
    b.speed = 34
    let airborne = 0,
      passed = false
    rival.trail = [-1, 1].map((z, i) => ({ p: new V(114, 0, z), n: new V(0, 1, 0), t: i }))
    for (let i = 0; i < 230; i++) {
      move(b, b.air ? trim : Key.gas | (b.p.x > 70 ? Key.boost : 0))
      if (b.air) airborne++
      if (b.old.x <= 114 && b.p.x > 114) {
        assert.ok(b.air && b.p.y > 2 && !hits(b, rival, i))
        passed = true
      }
      if (airborne && !b.air) break
    }
    assert.ok(passed && !b.air && Math.abs(surface(b.p, new V())) < 0.001)
    durations.push(airborne)
  }
  assert.ok(durations[1] > durations[0])
})

test('eight boost crossings shatter together and delayed clients agree on ownership, score and surviving trails', () => {
  const game = new Game(8, false, true)
  game.status = 'race'
  game.tick = 120
  game.elapsed = 120
  for (const b of game.bikes) {
    const victim = game.bikes[b.id ^ 1]
    const p = victim.p
    b.trail = [-1, 1].map((z, i) => ({
      p: p.clone().add(new V(0.36 * victim.d.x, 0, z)),
      t: 98 + i * 2,
      n: new V(0, 1, 0),
    }))
    b.keys = Key.boost
  }
  const windows = [new Game(8, false, true), new Game(8, false, true)]
  const frames = [JSON.stringify(snapshot(game, 0))]
  for (let i = 0; i < 270; i++) {
    game.step()
    if (i === 0) {
      assert.ok(game.bikes.every((b) => !b.alive && b.lives === 2))
      assert.equal(game.crashes.length, 8)
      assert.ok(game.stats.every((s) => s.kos === 1 && s.falls === 1))
    }
    if (game.tick % 3 === 0) frames.push(JSON.stringify(snapshot(game, game.tick - 3)))
  }
  const states = new Map<number, string>()
  const trace = (g: Game) =>
    JSON.stringify([
      g.crashes,
      g.stats,
      g.score,
      g.status,
      g.bikes.map((b) => [b.alive, b.phase, b.lives, b.trail.map((p) => p.t)]),
    ])
  // Ordered delivery over a 20 Hz stream, one and four frames of one-way delay.
  for (let step = 0; step < frames.length + 4; step++)
    for (const [i, delay] of [1, 4].entries()) {
      const j = step - delay
      if (j < 0 || j >= frames.length) continue
      const client = windows[i]
      receive(client, JSON.parse(frames[j]))
      if (!i) states.set(client.tick, trace(client))
      else assert.equal(trace(client), states.get(client.tick))
    }
  assert.equal(trace(windows[1]), trace(game))
})

test('own lines never award a knockout', () => {
  const game = new Game(2, false, true)
  game.status = 'race'
  game.tick = 60
  const b = game.bikes[0]
  b.trail = [-1, 1].map((z, t) => ({ p: b.p.clone().add(new V(0, 0, z)), n: b.n.clone(), t }))
  game.step()
  assert.equal(game.stats[0].falls, 1)
  assert.equal(game.stats[0].kos, 0)
  assert.equal(game.crashes[0].owner, 0)
})

import { Replay } from '../src/replay.ts'
test('replay wraps at ten seconds, preserves live state and seeks across deaths and respawns', () => {
  const g = new Game(8, true, true),
    replay = new Replay(8)
  g.status = 'race'
  const refs = new Map<number, string>()
  const state = (game: Game) => JSON.stringify(game.bikes.map((b) => [b.alive, b.trail.map((p) => p.t)]))
  for (let i = 0; i < 850; i++) {
    g.bikes[0].keys = 17
    g.step()
    replay.record(g)
    if (replay.end === g.tick) refs.set(g.tick, state(g))
  }
  assert.equal(replay.end - replay.begin, 600)
  const live = state(g)
  for (const [t, pose] of [...refs].reverse()) {
    if (t < replay.begin) break
    assert.equal(state(replay.read(t)), pose)
  }
  assert.equal(live, state(g))
  assert.ok(replay.tracks.every((track) => track.length <= 420))
  replay.record(new Game(8))
  assert.equal(replay.count, 0)
})

test('frame report preserves chronological order and bounds memory for long rides', () => {
  const t = new Trial()
  assert.equal(t.report(), undefined)
  for (let i = 0; i < 65539; i++) t.add(i === 65538 ? 42 : i === 3 ? 22 : 16, 1280)
  const report = t.report()!
  assert.equal(report.frameCount, 65536)
  assert.equal(report.frameIntervalsMs[0], 22)
  assert.equal(report.frameIntervalsMs.at(-1), 42)
  assert.equal(report.long, 2)
  assert.equal(report.p95, 16)
})

test('offset head-on impacts send both bikes away from the point of contact', () => {
  for (const offset of [-1.02, -0.8, -0.4, 0.4, 0.8, 1.02]) {
    const g = new Game(2, false, true)
    g.status = 'race'
    const [a, b] = g.bikes
    a.p.set(-24, -DROP, 0)
    b.p.set(24, -DROP, offset)
    a.speed = b.speed = 21
    a.keys = b.keys = Key.gas
    let deflected = false
    for (let tick = 0; tick < 76; tick++) {
      g.step()
      if (a.impact && !deflected) {
        deflected = true
        assert.ok(a.d.z * offset < 0 && b.d.z * offset > 0)
      }
    }
    // Capsules one metre wide pass cleanly outside that.
    assert.equal(deflected, Math.abs(offset) < 1)
    assert.ok(a.alive && b.alive && g.crashes.length === 0)
  }
})

test('standard bots intercept a sustained bank ride instead of following indefinitely', () => {
  const g = new Game(4, true, true)
  g.status = 'race'
  g.bikes[0].keys = Key.gas | Key.boost
  for (let i = 0; i < 60 * 240 && g.status === 'race'; i++) g.step()
  assert.ok(g.winner === 0 || g.winner === 1)
})

test('Team bots clear the grid without a pileup and spread out on approach', () => {
  for (const n of [4, 8]) {
    for (const format of [undefined, 'ctf', 'race', 'death'] as const) {
      const g = new Game(n, true, false, 0, 17, format)
      g.status = 'race'
      g.bikes[0].bot = true
      const starts = g.bikes.map((b) => b.p.clone())
      for (let tick = 0; tick < 108; tick++) {
        g.step()
        for (const b of g.bikes) {
          assert.ok(b.alive && b.impact === 0)
          assert.ok(b.p.toArray().every(Number.isFinite))
        }
      }
      assert.ok(g.bikes.every((b) => b.p.distanceTo(starts[b.id]) > 20))
    }
  }
})
