import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arenaFor, launchPad, padSpeed, strikesPost, stripeX } from '../src/arena.ts'
import { Prediction, snapshot } from '../src/network.ts'
import { BASE, CLOCK, PAD, RETURN, TARGET } from '../src/objectives.ts'
import { Replay } from '../src/replay.ts'
import { Bike, DROP, Game, Key, PHASE, RESPAWN } from '../src/sim.ts'

const layouts = ['foundry', 'rift'] as const

test('Both arenas give each team matching obstacles, launch pads and clear bases', () => {
  for (const id of layouts) {
    const { posts, pads } = arenaFor(id)
    assert.ok(posts.length > 0)
    assert.equal(pads.length, 2)
    for (const p of posts) {
      assert.ok(posts.some((q) => q.x === -p.x && q.z === -p.z && q.r === p.r && q.h === p.h))
      assert.ok(Math.hypot(p.x, p.z) + p.r < 96)
      for (const x of [-BASE, BASE]) assert.ok(Math.hypot(x - p.x, p.z) > p.r + PAD)
    }
    for (const p of pads) {
      assert.ok(pads.some((q) => q.x === -p.x && q.z === -p.z && q.r === p.r))
      assert.ok(Math.abs(Math.abs(p.x) - stripeX) < p.r)
    }
    assert.throws(() => new Game(2, true, false, 2, 1, undefined, id))
    assert.throws(() => new Game(2, true, false, 0, 1, 'race', id))
  }
})

test('Every starting lane clears the first second at full throttle in each supported mode', () => {
  for (const id of layouts)
    for (const count of [1, 2, 4, 8])
      for (const mode of count === 1 ? ['practice'] : ['classic', 'lives', 'ctf']) {
        const g = new Game(count, false, mode === 'lives', 0, 17, mode === 'ctf' ? 'ctf' : undefined, id)
        for (const b of g.bikes) {
          assert.ok(!strikesPost(b, id))
          b.keys = Key.gas
        }
        const countdown = g.timer
        for (let t = 0; t < countdown + 60; t++) g.step()
        assert.equal(g.tick, 60)
        assert.ok(g.bikes.every((b) => b.alive && b.speed > 24))
        assert.deepEqual(g.crashes, [])
      }
})

test('Launch pads require an inward crossing, speed, alignment and contact with the paint', () => {
  for (const id of layouts)
    for (const side of [-1, 1]) {
      function cross(speed: number, inward = true, z = 0, heading = 1) {
        const b = new Bike(0, 1)
        const step = inward ? 0.25 : -0.25
        b.old.set(side * (stripeX + step), -DROP, z)
        b.p.set(side * (stripeX - step), -DROP, z)
        b.d.set((inward ? -side : side) * heading, 0, Math.sqrt(1 - heading ** 2))
        launchPad(b, id, speed)
        return b
      }
      assert.ok(!cross(padSpeed - 0.01).air)
      assert.ok(!cross(padSpeed, false).air)
      assert.ok(!cross(padSpeed, true, 9).air)
      assert.ok(!cross(padSpeed, true, 0, 0.7).air)
      const b = cross(padSpeed)
      assert.ok(b.air && b.v.y > 0 && b.v.x * side < 0)
    }
})

test('Free Ride crosses the basin with one unboosted jump, while a slow approach hits only the Rift sill', () => {
  for (const id of layouts)
    for (const gas of [true, false]) {
      const g = new Game(1, false, false, 0, 17, undefined, id)
      const b = g.bikes[0]
      // Feather the throttle below the pad activation speed for the low route.
      g.status = 'race'
      let jumps = 0
      for (let i = 0; i < 940 && b.alive && b.p.x < BASE; i++) {
        b.keys = gas || b.speed < 20 ? Key.gas : 0
        const air = b.air
        g.step()
        if (b.air && !air) jumps++
        if (gas && Math.abs(b.p.x) < 7) assert.ok(b.air && b.p.y > -DROP + 3.2)
      }
      assert.equal(jumps, Number(gas))
      if (gas || id === 'foundry') {
        assert.ok(b.alive && !b.air && b.p.x >= BASE)
        assert.equal(b.p.y, 0)
      } else {
        assert.ok(!b.alive && strikesPost(b, id))
        assert.equal(g.crashes[0].owner, -2)
      }
    }
})

// Start just outside a tall post on the flat part of the basin and ride into it.
function approachPost(g: Game) {
  const post = arenaFor(g.mapId).posts.find((p) => p.x === 0 && p.z > 0 && p.z < 30 && p.h > 0)!
  const b = g.bikes[0]
  b.speed = 20
  b.p.set(-post.r - 0.7, -DROP, post.z)
  b.keys = Key.gas
  g.status = 'race'
  assert.ok(!strikesPost(b, g.mapId))
  return b
}

test('A Free Ride crash returns the rider to the same pad approach', () => {
  for (const id of layouts) {
    const g = new Game(1, false, false, 0, 17, undefined, id)
    const start = g.bikes[0].p.clone()
    approachPost(g)
    g.step()
    assert.equal(g.status, 'end')
    const delay = g.timer
    for (let t = 0; t < delay; t++) g.step()
    assert.equal(g.status, 'ready')
    assert.deepEqual(g.bikes[0].p, start)
    assert.deepEqual(g.bikes[0].old, start)
  }
})

test('A combat post costs one life, awards no knockout and allows a clear protected respawn', () => {
  for (const id of layouts) {
    const g = new Game(2, false, true, 0, 17, undefined, id)
    const b = approachPost(g)
    g.step()
    assert.deepEqual(g.crashes, [{ at: 1, victim: 0, owner: -2 }])
    assert.equal(g.stats[0].falls, 1)
    assert.ok(g.stats.every((s) => s.kos === 0))
    assert.equal(b.lives, 2)
    assert.equal(b.respawn, RESPAWN)
    for (let i = 0; i < RESPAWN; i++) g.step()
    assert.ok(b.alive && !strikesPost(b, id))
    assert.equal(b.phase, PHASE)
    for (let i = 0; i < PHASE; i++) g.step()
    assert.ok(b.alive && b.lives === 2)
    assert.equal(b.phase, 0)
  }
})

test('A crashed flag carrier drops the flag within reach of a teammate outside the post', () => {
  for (const id of layouts) {
    const g = new Game(4, false, false, 0, 17, 'ctf', id)
    const o = g.objective
    assert.ok(o?.kind === 'ctf')
    const carrier = approachPost(g)
    o.flags[1].rider = carrier.id
    g.step()
    assert.equal(g.crashes[0].owner, -2)
    assert.equal(o.flags[1].back, g.tick + RETURN)
    assert.equal(o.flags[1].rider, -1)
    assert.equal(o.flags[1].y, -DROP)
    const relay = g.bikes[2]
    relay.p.copy(carrier.p)
    relay.p.x -= 4
    g.step()
    assert.ok(relay.alive && !strikesPost(relay, id))
    assert.equal(o.flags[1].rider, relay.id)
    assert.equal(o.flags[1].back, 0)
    assert.deepEqual(g.score, [0, 0])
  }
})

test('The network predictor and replay retain the arena and reproduce a launch', () => {
  for (const id of layouts) {
    const g = new Game(2, false, true, 0, 17, undefined, id)
    g.status = 'race'
    const b = g.bikes[0]
    b.p.set(-stripeX - 0.7, -DROP, 0)
    b.speed = 34
    b.keys = Key.gas
    const client = new Game(2, false)
    const prediction = new Prediction(2, true)
    prediction.sync(JSON.parse(JSON.stringify(snapshot(g, 0))))
    prediction.update(client, 0, Key.gas, 0)
    g.step()
    g.step()
    assert.equal(client.mapId, id)
    assert.ok(b.air && client.bikes[0].air)
    assert.ok(client.bikes[0].p.distanceTo(b.p) < 0.001)
    const replay = new Replay(2)
    replay.record(g)
    const frame = replay.read(g.tick)
    assert.equal(frame.mapId, id)
    assert.ok(frame.bikes[0].air)
  }
})

test('Standard bots finish 2v2 combat and complete real flag runs on both layouts', () => {
  for (const id of layouts)
    for (const format of [undefined, 'ctf'] as const) {
      const g = new Game(4, true, !format, 0, 17, format, id)
      g.bikes[0].bot = true
      let airborneCarrier = false
      for (let t = 0; t < CLOCK + 300 && g.status !== 'over'; t++) {
        g.step()
        const o = g.objective
        if (o?.kind === 'ctf' && o.flags.some((f) => f.rider >= 0 && g.bikes[f.rider].air))
          airborneCarrier = true
      }
      assert.equal(g.status, 'over')
      assert.ok(g.bikes.every((b) => Number.isFinite(b.p.length())))
      if (g.objective?.kind === 'ctf') {
        assert.ok(airborneCarrier)
        assert.equal(g.score[g.winner], TARGET)
        for (const side of [0, 1]) {
          const total: number = g.objective.captures.reduce((n, v, i) => n + (i % 2 === side ? v : 0), 0)
          assert.equal(total, g.score[side])
        }
      } else {
        assert.ok(g.stats.some((s) => s.kos > 0))
        assert.ok(g.bikes.filter((b) => b.alive).every((b) => b.team === g.winner))
      }
    }
})
