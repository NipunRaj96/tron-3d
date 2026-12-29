import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Mesh } from 'three'
import { Game, Key, hits } from '../src/sim.ts'
import { DECK_RADIUS, STAGES, inside, location, sumoBumpers } from '../src/sumo.ts'
import { sumoScene } from '../src/sumoScene.ts'
import { Prediction, snapshot } from '../src/network.ts'
import { Replay } from '../src/replay.ts'

const maps = ['undertow', 'switchyard'] as const

test('Sumo domes leave room around the entire ring and move on the original schedule', () => {
  for (const id of maps) {
    const walls = sumoBumpers(id)
    assert.ok(walls.length)
    // Includes seed 737, which needs the deterministic fallback on Undertow.
    for (let seed = 0; seed < 800; seed++) {
      let d = location(2, seed * 94293, undefined, id)
      let deadline = 0
      for (let i = 0; i < 10; i++) {
        const [size, seconds] = STAGES[Math.min(i, STAGES.length - 1)]
        const radius = Math.max(1, size - Math.max(0, i - STAGES.length + 1) / 2)
        deadline += seconds * 60
        assert.equal(d.deadline, deadline)
        assert.equal(d.radius, radius)
        assert.ok(Math.hypot(d.x, d.z) + radius <= DECK_RADIUS - 10)
        for (const w of walls)
          assert.ok(Math.hypot(d.x - w.x, Math.max(0, Math.abs(d.z - w.z) - w.half)) >= w.r + radius + 7 - 1e-6)
        const next = location(2, d.seed, d, id)
        const hop = Math.hypot(next.x - d.x, next.z - d.z)
        assert.ok(hop >= next.radius + radius + 12 - 1e-6 && hop <= 132 + 1e-6)
        d = next
      }
    }
  }
})

test('Turbines kick sideways and rails reflect cleanly in simulation, prediction and replay', () => {
  for (const id of maps) {
    const g = new Game(2, false, false, 2, 1, undefined, id)
    g.status = 'race'
    const w = sumoBumpers(id)[0]
    const b = g.bikes[0]
    b.p.set(w.x - w.r - 0.25, 0, w.z)
    b.keys = Key.gas
    b.v.set(33, 0, 0)
    const prediction = new Prediction(2, false, 2),
      client = new Game(2, false)
    prediction.sync(JSON.parse(JSON.stringify(snapshot(g, 0))))
    prediction.update(client, 0, Key.gas, 0)
    g.step()
    assert.ok(b.alive && b.p.x === w.x - w.r && b.v.x < 0)
    assert.ok(id === 'undertow' ? b.v.z < -10 : b.v.z === 0)
    assert.equal(client.mapId, id)
    assert.deepEqual(client.bikes[0].p, b.p)
    assert.deepEqual(client.bikes[0].v, b.v)
    const replay = new Replay(2)
    replay.record(g)
    assert.equal(replay.read(1).mapId, id)
  }
})

test('Cosmetic trails remain harmless and a last-second shove can decide either map', () => {
  for (const id of maps) {
    const g = new Game(2, false, false, 2, 72, undefined, id)
    g.status = 'race'
    const [a, b] = g.bikes,
      d = g.sumo!
    g.tick = d.deadline - 6
    a.p.set(d.x + d.radius - 4.5, 0, d.z)
    a.v.set(33, 0, 0)
    a.keys = Key.gas | Key.boost
    b.p.set(d.x + d.radius - 0.5, 0, d.z)
    b.trail = [-2, 2].map((z, i) => ({
      p: a.p.clone().set(a.p.x + 0.25, 0, d.z + z),
      n: a.n.clone(),
      t: g.tick - 4 + i,
    }))
    g.step()
    assert.ok(hits(a, b, g.tick) && a.alive && b.alive)
    assert.equal(b.pusher, a.id)
    while (g.tick < d.deadline) g.step()
    assert.ok(a.alive && !b.alive)
    assert.equal(g.winner, a.team)
    assert.equal(g.stats[a.id].kos, 1)
  }
})

test('Bots navigate both layouts before the first deadline in duels, pairs and free-for-all', () => {
  for (const id of maps)
    for (const [count, teams] of [
      [2, 2],
      [4, 2],
      [8, 8],
    ]) {
      const g = new Game(count, true, false, teams, 94293, undefined, id)
      g.status = 'race'
      g.bikes[0].bot = true
      const arrivals = new Set<number>()
      const d = g.sumo!
      assert.deepEqual(d, location(teams, 94293, undefined, id))
      for (const b of g.bikes) assert.ok(!inside(d, b.p))
      while (g.tick < d.deadline - 1 && arrivals.size < count) {
        g.step()
        for (const b of g.bikes) if (inside(d, b.p)) arrivals.add(b.id)
      }
      assert.equal(arrivals.size, count)
    }
})

test('Sumo scenery batches each arena into a single reusable mesh and leaves Helix clear', () => {
  const scene = new Scene(),
    draw = sumoScene(scene)
  for (const id of [...maps, ...maps]) {
    draw(new Game(2, false, false, 2, 1, undefined, id))
    const visible = scene.children.filter((o) => o.visible)
    assert.equal(visible.length, 1)
    const mesh = visible[0] as Mesh
    assert.ok(mesh.isMesh && mesh.geometry.index)
    assert.ok(mesh.geometry.index.count < 60000)
    mesh.geometry.computeBoundingSphere()
    assert.ok(Number.isFinite(mesh.geometry.boundingSphere!.radius))
  }
  draw(new Game(2, false, false, 2))
  assert.equal(scene.children.length, 2)
  assert.ok(!scene.children.some((o) => o.visible))
  assert.deepEqual(sumoBumpers('helix'), [])
})
