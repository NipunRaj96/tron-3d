import { arenaFor } from '../src/arena.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, Bike, Key, PHASE, RESPAWN, basin, ASPECT } from '../src/sim.ts'
import {
  home,
  BASE,
  TARGET,
  CLOCK,
  RETURN,
  flagStep,
  raceStep,
  ARC,
  SECTORS,
  LAPS,
  FINISH,
  CIRCUIT_TRAIL_START,
  trailStartHint,
  INNER,
  OUTER,
  barriers,
  blocked,
  rail,
  crossed,
} from '../src/objectives.ts'
import { Prediction, snapshot } from '../src/network.ts'
import { Replay } from '../src/replay.ts'

function match(count = 4) {
  const g = new Game(count, false, false, 0, 17, 'ctf')
  g.status = 'race'
  const o = g.objective
  assert.ok(o?.kind === 'ctf')
  return { g, o }
}
function circuit(count = 4) {
  const g = new Game(count, false, false, 0, 17, 'race')
  g.status = 'race'
  const o = g.objective
  assert.ok(o?.kind === 'race')
  return { g, o }
}
function cross(b: Bike, line: number, direction = 1) {
  const a = line * ARC
  const r = 135
  b.old.set(Math.cos(a - direction * 0.002) * r, 0, Math.sin(a - direction * 0.002) * r)
  b.p.set(Math.cos(a + direction * 0.002) * r, 0, Math.sin(a + direction * 0.002) * r)
}

test('New matches require a supported two-team layout and a single ruleset', () => {
  for (const format of ['ctf', 'race'] as const) {
    assert.throws(() => new Game(3, true, false, 0, 17, format))
    assert.throws(() => new Game(4, true, true, 0, 17, format))
    assert.throws(() => new Game(4, true, false, 2, 17, format))
  }
})

test('Only grounded and unprotected riders can pick up or deliver a flag', () => {
  const { g, o } = match()
  const b = g.bikes[0]
  for (const x of [BASE, -BASE]) {
    b.p.set(x, 0, 0)
    b.phase = 1
    flagStep(g, o)
    b.phase = 0
    b.air = true
    flagStep(g, o)
    assert.equal(o.flags[1].rider, x > 0 ? -1 : 0)
    b.air = false
    flagStep(g, o)
  }
  assert.equal(o.captures[0], 1)
  assert.deepEqual(g.score, [1, 0])
  assert.deepEqual(o.flags, [home(0), home(1)])
})

test('Missing home flag blocks a capture until a defender touches it', () => {
  const { g, o } = match()
  const [a, b, c] = g.bikes
  a.p.set(BASE, 0, 0)
  b.p.set(-BASE, 0, 0)
  flagStep(g, o)
  a.p.set(-BASE, 0, 0)
  b.p.set(15, -14, 5)
  flagStep(g, o)
  assert.deepEqual(g.score, [0, 0])
  b.alive = false
  flagStep(g, o)
  assert.equal(o.flags[0].back, RETURN)
  assert.equal(o.flags[0].y, basin(Math.hypot(15, 5 * ASPECT)))
  assert.deepEqual(g.score, [0, 0])
  c.p.copy(b.p)
  flagStep(g, o)
  assert.deepEqual(g.score, [1, 0])
  assert.deepEqual(o.flags, [home(0), home(1)])
})

test('A shattered carrier drops a reachable flag, teammates can recover it before the auto-return', () => {
  const { g, o } = match()
  const [a, , c] = g.bikes
  a.p.set(BASE, 0, 0)
  flagStep(g, o)
  a.p.set(0, 55, 221)
  a.alive = false
  g.tick = 123
  flagStep(g, o)
  assert.equal(o.flags[1].z, 155)
  assert.equal(o.flags[1].y, 0)
  g.tick += RETURN - 1
  c.p.set(0, 0, 155)
  flagStep(g, o)
  assert.equal(o.flags[1].rider, c.id)
  assert.equal(o.flags[1].back, 0)
  c.alive = false
  flagStep(g, o)
  g.tick += RETURN - 1
  flagStep(g, o)
  assert.equal(o.flags[1].back, g.tick + 1)
  g.tick++
  flagStep(g, o)
  assert.deepEqual(o.flags[1], home(1))
})

test('Three captures end the match and keep individual credit through the results screen', () => {
  const { g, o } = match(2)
  const b = g.bikes[1]
  for (let i = 1; i <= TARGET; i++) {
    b.p.set(-BASE, 0, 0)
    flagStep(g, o)
    b.p.set(BASE, 0, 0)
    flagStep(g, o)
    assert.equal(g.score[1], i)
    assert.equal(g.status, i === TARGET ? 'end' : 'race')
  }
  assert.equal(g.winner, 1)
  for (let i = 0; i < 140; i++) g.step()
  assert.equal(g.status, 'over')
  assert.equal(o.captures[1], TARGET)
})

test('Final tick capture counts, level scores at time draw', () => {
  for (const deliver of [true, false]) {
    const { g, o } = match(2)
    g.tick = CLOCK - 1
    if (deliver) {
      o.flags[1].rider = 0
      g.bikes[0].p.set(-BASE, 0, 0)
    }
    g.step()
    assert.equal(g.status, 'end')
    assert.equal(g.winner, deliver ? 0 : -1)
  }
})

test('All riders start abreast in different lanes, rails turn them back into the track', () => {
  for (const n of [2, 4, 8]) {
    const { g } = circuit(n)
    assert.equal(new Set(g.bikes.map((b) => b.p.x)).size, n)
    for (const b of g.bikes) {
      assert.ok(b.p.x > INNER && b.p.x < OUTER && b.p.z === 0 && b.d.z === 1)
      assert.ok(!blocked(b))
    }
    const [a, b] = g.bikes
    a.p.x = INNER - 1
    b.p.x = OUTER + 1
    rail(a)
    rail(b)
    assert.equal(a.p.x, INNER)
    assert.equal(b.p.x, OUTER)
    assert.ok(a.d.x > 0 && b.d.x < 0)
  }
})

test('All 11 physical barriers block the marked spans, every sector has a path', () => {
  const b = circuit().g.bikes[0]
  assert.equal(barriers.length, 11)
  for (const { lo, hi, c, s } of barriers) {
    const r = (lo + hi) / 2
    b.p.set(c * r, 0, s * r)
    assert.ok(blocked(b))
  }
  for (let n = 0; n < SECTORS; n++) {
    const a = (n + 0.5) * ARC
    let open = 0
    for (let r = INNER + 1; r < OUTER; r++) {
      b.p.set(Math.cos(a) * r, 0, Math.sin(a) * r)
      if (!blocked(b)) open++
    }
    assert.ok(open >= 20)
  }
})

test('Gates reject shortcuts, riding backwards, the opposite radial and repeat crossings', () => {
  const { g, o } = circuit()
  const [b] = g.bikes
  cross(b, 2)
  raceStep(g, o)
  cross(b, 1, -1)
  raceStep(g, o)
  cross(b, 1 + SECTORS / 2, -1)
  assert.ok(!crossed(b, 0))
  raceStep(g, o)
  assert.equal(o.passed[0], 0)
  cross(b, 1)
  raceStep(g, o)
  raceStep(g, o)
  assert.equal(o.passed[0], 1)
})

test('The first bike through three full laps wins for the team, simultaneous rivals draw', () => {
  for (const tie of [false, true]) {
    const { g, o } = circuit()
    for (let line = 1; line <= LAPS * SECTORS; line++) {
      cross(g.bikes[3], line)
      if (tie) cross(g.bikes[0], line)
      raceStep(g, o)
      assert.equal(g.score[1], line)
      assert.equal(g.status, line < FINISH ? 'race' : 'end')
    }
    assert.equal(g.winner, tie ? -1 : 1)
    assert.equal(o.passed[1], 0)
  }
})

test('Circuit grid rolls out without trails for four seconds, then starts from current positions', () => {
  assert.equal(CIRCUIT_TRAIL_START, 240)
  assert.equal(trailStartHint(0, CIRCUIT_TRAIL_START), 'TRAILS IN 4s')
  assert.equal(trailStartHint(59, CIRCUIT_TRAIL_START), 'TRAILS IN 4s')
  assert.equal(trailStartHint(60, CIRCUIT_TRAIL_START), 'TRAILS IN 3s')
  assert.equal(trailStartHint(119, CIRCUIT_TRAIL_START), 'TRAILS IN 3s')
  assert.equal(trailStartHint(240, CIRCUIT_TRAIL_START), '')
  for (const n of [2, 4, 8]) {
    const g = new Game(n, true, false, 0, 17, 'race')
    g.status = 'race'
    g.bikes[0].keys = Key.gas | Key.left
    while (g.tick < CIRCUIT_TRAIL_START - 1) g.step()
    assert.ok(g.bikes[0].alive)
    assert.ok(g.bikes.every((b) => b.trail.length === 0))
    assert.ok(snapshot(g, 0).bikes.every((b) => b.points.length === 0))
    g.step()
    const rider = g.bikes[0]
    assert.equal(rider.trail.length, 1)
    assert.equal(rider.trail[0].t, CIRCUIT_TRAIL_START)
    assert.ok(rider.trail[0].p.distanceTo(rider.p) < 1.2)
    g.step()
    g.step()
    assert.equal(rider.trail.length, 2)
  }
})

test('Barriers remain solid during rollout, and other modes emit trails immediately', () => {
  const { g } = circuit(2)
  const b = g.bikes[0]
  const { c, s } = barriers[0]
  b.p.set(c * 109, 0, s * 109)
  b.d.set(-s, 0, c)
  g.step()
  assert.equal(g.crashes[0].owner, -2)
  assert.equal(b.respawn, RESPAWN)
  for (const other of [match(2).g, new Game(2, false, true), new Game(2, false), new Game(1)]) {
    other.status = 'race'
    other.bikes[0].keys = Key.gas
    other.step()
    other.step()
    assert.equal(other.bikes[0].trail[0].t, 2)
  }
})

test('Barrier crashes restart at the previous gate without drawing a trail across the track', () => {
  const { g, o } = circuit(2)
  const b = g.bikes[0]
  const { c, s } = barriers[1]
  o.passed[0] = 1
  b.p.set(c * 145, 0, s * 145)
  b.d.set(-s, 0, c)
  b.speed = 24
  g.tick = CIRCUIT_TRAIL_START + 1
  g.step()
  assert.equal(b.respawn, RESPAWN)
  assert.equal(g.crashes[0].owner, -2)
  assert.equal(b.trail.length, 1)
  for (let i = 0; i < RESPAWN; i++) g.step()
  assert.ok(b.alive)
  assert.equal(b.phase, PHASE)
  assert.ok(Math.abs(Math.atan2(b.p.z, b.p.x) - ARC) < 0.01)
  for (let i = 0; i < PHASE; i++) g.step()
  assert.equal(b.phase, 0)
  assert.equal(o.passed[0], 1)
  assert.ok(b.trail.every((pt) => pt.t >= CIRCUIT_TRAIL_START + 2 + RESPAWN + PHASE))
})

test('Replays and server frames keep independent flag and gate history during prediction', () => {
  for (const { g, o } of [circuit(), match()]) {
    const replay = new Replay(4)
    g.tick = 3
    if (o.kind === 'ctf') o.flags[1].rider = 2
    else o.passed[2] = 11
    replay.record(g)
    const frame = snapshot(g, 0)
    g.tick = 6
    if (o.kind === 'ctf') o.flags[1].rider = -1
    else o.passed[2]++
    replay.record(g)
    assert.notDeepEqual(frame.objective, o)
    assert.deepEqual(replay.read(3).objective, frame.objective)
    assert.deepEqual(replay.read(6).objective, o)
    const p = new Prediction(4, false, 0, o.kind)
    p.sync(frame)
    const client = new Game(4, false, false, 0, 17, o.kind)
    p.update(client, 0, 17, 0.08)
    assert.deepEqual(client.objective, frame.objective)
    // The clock runs on between frames, so gates and crushers move smoothly.
    assert.equal(client.tick, 3 + Math.round(0.08 * 60))
  }
})

test('A cut across the finish wins the duel before gate credit. A friendly trail lets the finisher through', () => {
  for (const owner of [0, 1, 2]) {
    const { g, o } = circuit(4)
    const rider = g.bikes[0]
    o.passed[0] = g.score[0] = FINISH - 1
    g.tick = 42
    rider.speed = 24
    rider.p.set(150, 0, -0.16)
    g.bikes[owner].trail = [149, 151].map((x, i) => ({
      p: rider.p.clone().set(x, 0, 0),
      n: rider.n.clone(),
      t: i * 2,
    }))
    g.step()
    const friendly = owner === 2
    assert.equal(rider.alive, friendly)
    assert.equal(g.status, friendly ? 'end' : 'race')
    assert.equal(g.score[0], friendly ? FINISH : FINISH - 1)
    if (!friendly) assert.equal(g.crashes[0].owner, owner)
  }
})

test('A carrier cut down at the base drops the flag before scoring, and a teammate can finish the run', () => {
  const { g, o } = match()
  const [carrier, opponent, relay] = g.bikes
  g.tick = 42
  o.flags[1].rider = carrier.id
  carrier.p.set(-BASE + 10.1, 0, 0)
  carrier.d.set(-1, 0, 0)
  opponent.trail = [-1, 1].map((z, i) => ({
    p: carrier.p.clone().set(-BASE + 9.8, 0, z),
    n: carrier.n.clone(),
    t: i * 2,
  }))
  g.step()
  assert.equal(carrier.alive, false)
  assert.equal(g.stats[opponent.id].kos, 1)
  assert.equal(o.flags[1].back, g.tick + RETURN)
  assert.deepEqual(g.score, [0, 0])
  // Collect from the safe side of the ribbon.
  relay.p.set(-BASE + 7, 0, 0)
  g.step()
  assert.deepEqual(g.score, [1, 0])
  assert.equal(o.captures[carrier.id], 0)
  assert.equal(o.captures[relay.id], 1)
})

test('A flag dropped against a stack rolls to where a bike can reach it', () => {
  for (const id of ['foundry', 'rift'] as const)
    for (const p of arenaFor(id).posts) {
      const g = new Game(2, false, false, 0, 1, 'ctf', id)
      g.status = 'race'
      const o = g.objective
      assert.ok(o?.kind === 'ctf')
      o.flags[1].rider = 0
      g.bikes[0].p.set(p.x + p.r, 0, p.z)
      g.bikes[0].alive = false
      g.bikes[0].respawn = 100
      g.step()
      const f = o.flags[1]
      assert.ok(f.back)
      for (const q of arenaFor(id).posts) assert.ok(Math.hypot(f.x - q.x, f.z - q.z) > q.r + 3, id)
    }
})
test('Circuit bots never repeat one crash until the race ends', () => {
  for (const seed of [95037, 31681, 7]) {
    const g = new Game(4, true, false, 0, seed, 'race')
    g.bikes[0].bot = true
    while (g.status !== 'over' && g.elapsed < 60 * 180) g.step()
    assert.equal(g.status, 'over')
    assert.ok(Math.max(...g.stats.map((s) => s.falls)) <= 5, 'seed ' + seed)
  }
})
