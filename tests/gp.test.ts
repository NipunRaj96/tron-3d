import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../src/sim.ts'
import { gpInput, gpLocked, gpOrder, gpTrack, gpTracks, GP_SECTORS, HALF, locate, WALL } from '../src/gp.ts'
import { snapshot, receive } from '../src/network.ts'
import { Replay } from '../src/replay.ts'

function create(id: string, seed = 3) {
  const g = new Game(8, true, false, 0, seed, 'gp', id as never)
  const o = g.objective
  assert(o?.kind === 'gp')
  return { g, o }
}
test('Every track closes on itself, never overlaps and gets twistier', () => {
  for (const id of gpTracks) {
    const t = gpTrack(id)
    assert(t.length > 1500 && t.length < 3200)
    for (let i = 0; i < t.n; i++) {
      const j = (i + 1) % t.n
      const step = Math.hypot(t.x[j] - t.x[i], t.z[j] - t.z[i])
      assert(step > 3 && step < 5, id + ' has a gap at ' + i)
      assert(Math.abs(t.y[j] - t.y[i]) < 1.6, id + ' has a cliff at ' + i)
      for (let k = i + 26; k < t.n && k - i < t.n - 26; k++)
        assert(Math.hypot(t.x[k] - t.x[i], t.z[k] - t.z[i]) > WALL * 2 + 4, id + ' touches itself')
    }
  }
  const tight = (id: string) => gpTrack(id).k.filter((k) => Math.abs(k) > 1 / 24).length
  assert(tight('redline') < tight('starfall') && tight('starfall') < tight('plunge'))
})
test('The grid lines up behind the start with nobody on top of anybody', () => {
  const { g, o } = create('redline')
  const order = gpOrder(g, o)
  assert.equal(order.indexOf(0), 5)
  for (const a of g.bikes) for (const b of g.bikes) if (a.id < b.id) assert(a.p.distanceTo(b.p) > 4)
})
test('A lap only counts in the right direction and through every sector', () => {
  const { g, o } = create('redline')
  g.status = 'race'
  const t = gpTrack('redline'),
    b = g.bikes[0]
  for (const other of g.bikes) other.bot = false
  const place = (s: number) => {
    const i = Math.floor((((s % 1) + 1) % 1) * t.n)
    b.p.set(t.x[i], t.y[i], t.z[i])
    b.d.set(t.tx[i], 0, t.tz[i])
    b.speed = 0
    g.step()
  }
  place(0.01)
  assert.equal(o.passed[0], 0)
  place(0.6)
  assert.equal(o.passed[0], 0, 'cut the track')
  place(-0.02)
  place(0.01)
  assert.equal(o.passed[0], 0, 'crossed the line backwards')
  for (let k = 1; k <= GP_SECTORS; k++) place((k + 0.2) / GP_SECTORS)
  assert.equal(o.passed[0], GP_SECTORS)
})
test('The barrier holds a flat-out bike and gravel slows it', () => {
  const { g } = create('plunge')
  g.status = 'race'
  const b = g.bikes[0]
  for (let i = 0; i < 900; i++) {
    b.keys = 1
    g.step()
    assert(Math.abs(locate(gpTrack('plunge'), b.p.x, b.p.z).off) < WALL + 0.6)
  }
  const { g: h } = create('redline')
  h.status = 'race'
  const wide = h.bikes[0],
    t = gpTrack('redline')
  wide.p.x -= t.tz[0] * (HALF + 4 - 3.6)
  wide.p.z += t.tx[0] * (HALF + 4 - 3.6)
  wide.speed = 60
  for (let i = 0; i < 50; i++) h.step()
  assert(wide.speed < 40)
})
test('Bots finish cleanly, a good rider can win and a parked one comes last', () => {
  for (const id of ['redline', 'plunge']) {
    for (const pro of [true, false]) {
      const { g, o } = create(id)
      g.skill = 0
      while (g.status !== 'over' && g.tick < 60 * 200) {
        g.bikes[0].keys = pro && !o.done.includes(0) ? gpInput(g.bikes[0], g, o, 0.95) : 0
        g.step()
      }
      assert.equal(g.status, 'over')
      assert.equal(o.done.length, 8)
      assert.equal(o.done.indexOf(0), pro ? 0 : 7)
      assert.equal(g.winner, o.done[0])
      assert(g.bikes.every((b) => b.alive && !b.trail.length))
    }
  }
})
test('Tracks unlock in order and the message names the race to win', () => {
  assert.equal(gpLocked('redline', 0), '')
  assert.equal(gpLocked('seabreak', 1), '')
  assert.match(gpLocked('seabreak', 0), /top 3 on Redline/)
  assert(gpLocked('plunge'))
  assert.equal(gpLocked('helix', 0), '')
})
test('Places survive a snapshot and a replay', () => {
  const { g, o } = create('starfall')
  o.done = [4, 0]
  g.bikes[1].bot = false
  const replay = new Replay(8)
  g.status = 'race'
  g.step()
  replay.record(g)
  const copy = create('starfall').g
  receive(copy, snapshot(g, 0))
  for (const other of [copy, replay.read(g.tick)]) {
    assert(other.objective?.kind === 'gp')
    assert.deepEqual(other.objective.done, [4, 0])
    assert.equal(other.bikes[5].team, 5)
  }
})
