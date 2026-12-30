import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game, Key, hits } from '../src/sim.ts'
import { inside, location, drive, DECK_RADIUS, STAGES, validTeams } from '../src/sumo.ts'
import { Prediction, receive, snapshot } from '../src/network.ts'
import { Replay } from '../src/replay.ts'
function match(count = 4, teams = 4) {
  const g = new Game(count, false, true, teams, 72)
  g.status = 'race'
  return g
}
test('Sumo starts evenly spaced teams on the perimeter, all with one life', () => {
  for (let count = 2; count <= 8; count++)
    for (let teams = 2; teams <= count; teams++) {
      if (!validTeams(count, teams)) {
        assert.throws(() => match(count, teams))
        continue
      }
      const g = match(count, teams)
      for (const b of g.bikes) {
        assert.equal(b.team, b.id % teams)
        assert.equal(b.lives, 1)
        assert.ok(!g.threeLives && b.p.length() < DECK_RADIUS && b.p.dot(b.d) < -136)
        assert.ok(!inside(g.sumo!, b.p))
        for (const o of g.bikes) if (o !== b) assert.ok(o.p.distanceTo(b.p) > 8.9)
      }
      for (let i = 1; i < teams; i++)
        assert.ok(Math.abs(g.bikes[i].d.dot(g.bikes[i - 1].d) - Math.cos((Math.PI * 2) / teams)) < 1e-6)
    }
})
test('dome locations shrink on schedule, never overlap and stay on the flat deck', () => {
  for (let seed = 0; seed < 1000; seed++) {
    let d = location(4, seed * 12203)
    for (let i = 0; i < 14; i++) {
      const [size, time] = STAGES[Math.min(i, 6)]
      // Sudden death closes in by half a metre a dome, down to one.
      const radius = Math.max(1, size - Math.max(0, i - 6) / 2)
      assert.equal(d.radius, radius)
      assert.ok(Math.hypot(d.x, d.z) + radius <= DECK_RADIUS - 10)
      const next = location(d.teams, d.seed, d)
      assert.ok(Math.hypot(next.x - d.x, next.z - d.z) > radius + next.radius)
      assert.ok(Math.hypot(next.x - d.x, next.z - d.z) <= 132.001)
      if (!i) assert.equal(d.deadline, time * 60)
      assert.equal(next.deadline - d.deadline, STAGES[Math.min(i + 1, 6)][1] * 60)
      d = next
    }
  }
})
test('leave, re-enter at the last tick, survive. At zero the exact edge counts, outside explodes', () => {
  const g = match(),
    d = g.sumo!
  d.x = d.z = 0
  const [a, b, c, f] = g.bikes
  a.p.set(39, 0, 0)
  b.p.set(-40, 0, 0)
  c.p.set(0, 0, -40.001)
  f.p.set(0, 0, 40.001)
  g.tick = d.deadline - 3
  a.v.set(61, 0, 0)
  g.step()
  assert.ok(a.alive && !inside(d, a.p))
  g.step()
  assert.ok(g.bikes.every((b) => b.alive))
  a.v.set(-65, 0, 0)
  g.step()
  assert.deepEqual(
    g.bikes.map((b) => b.alive),
    [true, true, false, false],
  )
  assert.equal(g.sumo?.index, 1)
  assert.equal(g.crashes.length, 2)
  assert.equal(g.status, 'race')
  const next = g.sumo!
  a.p.set(next.x, 0, next.z)
  a.v.set(0, 0, 0)
  b.p.set(next.x + 40, 0, next.z)
  g.tick = next.deadline - 1
  g.step()
  assert.equal(g.status, 'end')
  assert.equal(g.winner, 0)
  for (let i = 0; i < 141; i++) g.step()
  assert.equal(g.status, 'over')
})
test('with everyone outside the closest bike wins, and two surviving teammates share the win', () => {
  for (const [near, winner] of [
    [undefined, -1],
    [1, 1],
    [2, 2],
  ] as const) {
    const g = match(6, 3)
    const d = g.sumo!
    g.bikes.forEach((b, i) =>
      b.p.set(d.x + Math.cos(i) * (d.radius + 8), 0, d.z + Math.sin(i) * (d.radius + 8)),
    )
    // Team 1 has one bike just short of the ring. Team 2 has both inside.
    if (near === 1) g.bikes[1].p.set(d.x + d.radius + 2, 0, d.z)
    if (near === 2) for (const b of g.bikes) if (b.team === 2) b.p.set(d.x + b.id * 2, 0, d.z)
    g.tick = d.deadline - 1
    g.step()
    assert.equal(g.status, 'end')
    assert.equal(g.winner, winner)
    assert.equal(g.crashes.length, near === 2 ? 4 : 6)
  }
})
test('crossing even a normally lethal enemy ribbon leaves the Sumo rider alive', () => {
  const g = match(),
    [a, b] = g.bikes
  g.tick = 30
  a.p.set(-0.3, 0, 0)
  a.v.set(33, 0, 0)
  b.trail = [-2, 2].map((z, i) => ({ p: b.p.clone().set(0, 0, z), t: 20 + i, n: b.n.clone() }))
  g.step()
  assert.ok(hits(a, b, g.tick))
  assert.ok(a.alive && a.lives === 1)
  for (let i = 0; i < 70; i++) g.step()
  assert.ok(g.bikes.every((b) => b.alive && b.trail.length === 30))
})
test('Sumo brake, reverse, boost and contact transfer momentum without a crash', () => {
  const g = match(2, 2),
    [a, b] = g.bikes
  for (let i = 0; i < 100; i++) drive(a, Key.gas)
  for (let i = 0; i < 120; i++) drive(a, Key.brake)
  assert.equal(a.speed, 0)
  drive(a, 0)
  for (let i = 0; i < 32; i++) drive(a, Key.brake)
  assert.ok(a.v.x < 0)
  a.v.set(33, 0, 0)
  a.p.set(-4, 0, 0)
  a.keys = Key.boost | Key.gas
  b.p.set(0, 0, 0)
  g.step()
  // The rammed bike takes most of the speed. The attacker follows through
  // behind it instead of springing back.
  assert.ok(b.v.x > 28 && b.impact > a.impact && b.pusher === a.id)
  assert.ok(a.v.x > 5 && a.v.x < b.v.x)
  assert.ok(a.alive && b.alive)
})
test('server snapshots, prediction and replay agree across a dome move and elimination', () => {
  const g = match(8, 4),
    d = g.sumo!
  const replay = new Replay(8),
    client = new Game(8, false),
    live = new Game(8, false),
    predict = new Prediction(8, false, 4)
  g.bikes[0].p.set(d.x - 5, 0, d.z)
  g.bikes[3].p.set(d.x + 5, 0, d.z)
  g.tick = d.deadline - 120
  let last = 0
  for (let i = 0; i < 132; i++) {
    g.step()
    if (g.tick % 3 !== 0) continue
    const frame = JSON.parse(JSON.stringify(snapshot(g, last)))
    receive(client, frame)
    predict.sync(frame)
    predict.update(live, 0, 0, 1 / 60)
    replay.record(client)
    last = g.tick
    assert.deepEqual(live.sumo, g.sumo)
    assert.deepEqual(
      live.bikes.map((b) => [b.team, b.alive, b.trail.length]),
      g.bikes.map((b) => [b.team, b.alive, b.trail.length]),
    )
  }
  assert.equal(replay.read(d.deadline - 2).sumo?.index, 0)
  assert.equal(replay.read(d.deadline - 2).bikes.filter((b) => b.alive).length, 8)
  assert.equal(replay.read(d.deadline).sumo?.index, 1)
  assert.deepEqual(
    replay
      .read(d.deadline)
      .bikes.filter((b) => b.alive)
      .map((b) => b.team),
    [0, 3],
  )
})

test('Holding a Sumo brake through a snapshot still holds the stop until the next press', () => {
  const game = match(2, 2)
  const rider = game.bikes[0]
  rider.v.set(18, 0, 0)
  rider.keys = Key.brake
  for (let tick = 0; tick < 60; tick++) game.step()
  const prediction = new Prediction(2, false, 2)
  prediction.sync(JSON.parse(JSON.stringify(snapshot(game, 0))))
  const client = match(2, 2)
  prediction.update(client, 0, Key.brake, 0.12)
  assert.equal(client.bikes[0].speed, 0)
  rider.keys = 0
  game.step()
  prediction.sync(JSON.parse(JSON.stringify(snapshot(game, 0))))
  prediction.update(client, 0, Key.brake, 0.12)
  assert.ok(client.bikes[0].v.x < 0)
})
