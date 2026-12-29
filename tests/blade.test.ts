import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../src/sim.ts'
import { BLADE_FINISH, BLADE_TIME, DECK, screened, bulkheads, RAMP_END } from '../src/blade.ts'
import { snapshot, receive } from '../src/network.ts'
import { Replay } from '../src/replay.ts'
import { saveGame, loadGame } from '../worker/rooms.ts'

function create(n = 4) {
  const g = new Game(n, false, false, 0, 1, 'blade')
  const o = g.objective
  assert(o?.kind === 'blade')
  g.status = 'race'
  return { g, o }
}
test('Bastion has separate starts, individual unlocks and a rideable return', () => {
  const { g, o } = create()
  const rider = g.bikes[1]
  assert.equal(rider.p.y, DECK)
  assert.equal(g.bikes[0].p.y, 0)
  rider.p.set(BLADE_FINISH - 0.1, DECK, 0)
  rider.speed = 36
  rider.keys = 1
  g.step()
  assert.deepEqual(o.armed, [false, true, false, false])
  assert.equal(g.status, 'race')
  for (let i = 0; i < 65; i++) g.step()
  assert(rider.p.x >= RAMP_END)
  assert.equal(rider.p.y, 0)
  assert.equal(g.bikes[3].p.y, DECK)
})
test('Two finishers each keep their own blades across replay, room restoration and snapshot', () => {
  const { g, o } = create(8)
  for (const i of [1, 5]) {
    const b = g.bikes[i]
    b.p.set(BLADE_FINISH - 0.1, DECK, i * 2)
    b.speed = 25
  }
  g.step()
  assert.deepEqual(o.armed, [false, true, false, false, false, true, false, false])
  const replay = new Replay(8)
  replay.record(g)
  const copy = create(8).g
  receive(copy, snapshot(g, 0))
  const restored = loadGame(saveGame(g))
  o.armed.fill(false)
  for (const other of [copy, restored, replay.read(g.tick)]) {
    const state = other.objective
    assert(state?.kind === 'blade')
    assert(state.armed[1] && state.armed[5] && !state.armed[3] && !state.armed[7])
  }
})
test('Hitting a bulkhead eliminates permanently with no respawn', () => {
  const { g } = create()
  const w = bulkheads[0]
  const b = g.bikes[1]
  b.p.set(w.x, DECK, w.lo + 5)
  g.step()
  assert(!b.alive)
  for (let i = 0; i < 220; i++) g.step()
  assert(!b.alive)
  assert.equal(b.lives, 0)
  assert.equal(b.respawn, 0)
})
test('Laser defense telegraphs a fixed interception. A boost dodges it.', () => {
  assert(screened(-132, 78, -132, 0, false))
  for (const evade of [false, true]) {
    const { g, o } = create(2)
    g.bikes[0].p.set(0, 0, 72)
    g.bikes[0].d.set(0, 0, -1)
    g.bikes[1].p.set(0, DECK, 0)
    o.next[0] = 0
    g.step()
    assert.equal(o.beams.length, 1)
    g.bikes[1].keys = evade ? 17 : 0
    const fire = o.beams[0].fire
    while (g.tick < fire) g.step()
    assert.equal(g.bikes[1].alive, evade)
    if (!evade) assert.equal(g.winner, 0)
  }
})
test('Armed riders fire repeatedly, track defenders and end a single-life match', () => {
  const { g, o } = create(2)
  const r = g.bikes[1],
    foe = g.bikes[0]
  r.p.set(170, 0, 69)
  r.d.set(-1, 0, 0)
  foe.p.set(5, 0, 69)
  foe.d.set(0, 0, 1)
  foe.keys = 1
  o.armed[1] = true
  o.next[1] = 0
  g.step()
  assert.equal(o.shots.length, 1)
  for (let i = 0; i < 42; i++) g.step()
  assert(o.shots.length >= 2)
  for (let i = 0; i < 100 && foe.alive; i++) g.step()
  assert(!foe.alive)
  assert.equal(g.winner, 1)
  assert.equal(g.stats[1].kos, 1)
  assert.equal(create().o.armed[1], false)
})
test('Unlimited camping ends with the defenders winning at the deadline', () => {
  const { g } = create()
  g.tick = BLADE_TIME - 1
  g.step()
  assert.equal(g.winner, 0)
})
test('Bots finish every match size, and neither the runners nor the defenders always win', () => {
  const wins = [0, 0]
  for (const n of [2, 4, 8]) {
    let armed = 0
    for (let start = 0; start < 12; start++) {
      const { g, o } = create(n)
      g.bikes.forEach((b) => {
        b.bot = true
        b.p.z += (((start * 7 + b.id * 3) % 11) - 5) / 2
      })
      while (g.status === 'race' && g.tick < BLADE_TIME) g.step()
      assert(g.tick < BLADE_TIME && g.score.includes(0))
      if (o.armed.some(Boolean)) armed++
      if (g.winner >= 0) wins[g.winner]++
    }
    assert(armed > 0)
  }
  assert(Math.min(...wins) >= 8, wins.join('-'))
})
