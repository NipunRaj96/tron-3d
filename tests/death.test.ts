import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../src/sim.ts'
import {
  bounds,
  level,
  gateCenter,
  gates,
  deathBlocked,
  deathMove,
  deathStep,
  checkpoints,
  jumpX,
  landingX,
  finishX,
} from '../src/death.ts'
import { Replay } from '../src/replay.ts'
import { snapshot, Prediction } from '../src/network.ts'
import { play, saveGame, loadGame } from '../worker/rooms.ts'
// @ts-expect-error Node's built-in SQLite adapter is used only by tests.
import { database } from '../scripts/local-db.mjs'
function race(n = 4, seed = 0) {
  const g = new Game(n, true, false, 0, seed, 'death')
  g.status = 'race'
  return g
}
test('Death Race has one launch line, opposing sides, two split roads and a shared crossing', () => {
  const g = race()
  assert.deepEqual(
    g.bikes.map((b) => b.p.x),
    [0, 0, 0, 0],
  )
  assert.deepEqual(
    g.bikes
      .slice()
      .sort((a, b) => a.p.z - b.p.z)
      .map((b) => b.team),
    [0, 0, 1, 1],
  )
  assert.deepEqual(
    race(4, 1)
      .bikes.slice()
      .sort((a, b) => a.p.z - b.p.z)
      .map((b) => b.team),
    [1, 1, 0, 0],
  )
  for (const x of [300, 880]) assert.ok(bounds(x, -1)[1] < bounds(x, 1)[0])
  for (const x of [18, 505, 602, 1210, 1455]) assert.ok(bounds(x, -1)[1] === bounds(x, 1)[0])
  assert.ok(level(310, -34) > 7 && level(310, 40) < 0)
  assert.ok(bounds(1220, 1)[1] > bounds(550, 1)[1])
})
test('Gates share their moving aperture with the collision solver, and cover is solid', () => {
  const b = race().bikes[0]
  for (let i = 0; i < 2; i++)
    for (const tick of [1, 88, 166, 422]) {
      b.p.set(gates[i], 0, gateCenter(i, tick))
      assert.equal(deathBlocked(b, tick), false)
      b.p.z += 11
      assert.equal(deathBlocked(b, tick), true)
    }
  b.p.set(1160, 0, -13)
  assert.equal(deathBlocked(b, 0), true)
})
test('A fast approach clears the jump, a slow approach falls and the bypass stays grounded', () => {
  for (const trial of ['fast', 'slow', 'bypass']) {
    const b = race().bikes[0]
    b.speed = trial === 'fast' ? 34 : 15
    const lane = bounds(jumpX - 1, trial === 'bypass' ? 1 : -1)
    b.p.set(jumpX - 1, level(jumpX - 1, lane[0] + 10), lane[0] + 10)
    let hit = false,
      flew = false
    for (let i = 0; i < 250 && b.p.x < landingX + 25; i++) {
      deathMove(b, trial === 'fast' ? 17 : trial === 'slow' ? 2 : 1)
      flew ||= b.air
      if (deathBlocked(b, i)) {
        hit = true
        break
      }
    }
    assert.equal(hit, trial === 'slow', trial)
    assert.equal(flew, trial !== 'bypass')
    if (!hit) assert.ok(b.p.x > landingX && !b.air && b.p.y === 0)
  }
})
test('One rider wins for the entire team, with no checkpoint skips or dead finishes', () => {
  const g = race(),
    b = g.bikes[3],
    o = g.objective!
  assert(o.kind === 'death')
  b.old.x = finishX - 1
  b.p.x = finishX + 1
  deathStep(g, o)
  assert.equal(o.passed[3], 0)
  for (const mark of checkpoints.slice(1)) {
    b.old.x = mark - 0.1
    b.p.x = mark + 0.1
    deathStep(g, o)
  }
  assert.equal(g.status, 'end')
  assert.equal(g.winner, 1)
  assert.deepEqual(g.score, [0, 7])
})
test('Skybreak respawn returns to the last shared checkpoint, and restores after replay and room recovery', () => {
  const g = race(),
    b = g.bikes[0],
    o = g.objective!
  assert(o.kind === 'death')
  o.passed[0] = 3
  b.p.set(624, 0, 24)
  g.step()
  assert(!b.alive)
  for (let t = 0; t < 180; t++) g.step()
  assert(b.alive && b.phase > 0 && Math.abs(b.p.x - 570) < 1)
  const r = new Replay(4)
  r.record(g)
  r.read(g.tick)
  const p = new Prediction(4, false, 0, 'death', 'viaduct')
  p.sync(snapshot(g, 0))
  for (const state of [loadGame(saveGame(g)), r.view, p.base]) {
    assert.equal(state.mapId, 'viaduct')
    assert.deepEqual(state.objective, g.objective)
  }
})
test('Map rules separate queues, reject incompatible combinations and carry through an invite', async () => {
  const db = database()
  const a = await play(db, { type: 'queue', count: 2, mapId: 'rift' })
  const b = await play(db, { type: 'queue', count: 2, mapId: 'foundry' })
  assert.notEqual(a.code, b.code)
  for (const m of [
    { format: 'race', mapId: 'rift' },
    { format: 'death', mapId: 'helix' },
    { mapId: 'toString' },
    { mapId: 'switchyard' },
  ]) {
    // Intentionally supply invalid input at the wire boundary.
    assert.equal(
      (await play(db, { type: 'create', count: 2, ...m } as Parameters<typeof play>[1])).type,
      'error',
    )
  }
  const host = await play(db, { type: 'create', format: 'death', count: 2 })
  const guest = await play(db, { type: 'join', code: host.code })
  assert.equal(guest.mapId, 'viaduct')
  await play(db, { ...host, type: 'ready', action: 'a' })
  const match = await play(db, { ...guest, type: 'ready', action: 'b' })
  assert.equal(match.frame.mapId, 'viaduct')
  assert.equal(match.frame.objective.kind, 'death')
})
