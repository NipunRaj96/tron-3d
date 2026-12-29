import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Scene } from 'three'
import { Game } from '../src/sim.ts'
import { checkpoints } from '../src/death.ts'
import { parkourScene } from '../src/parkourScene.ts'
import {
  parkourBlocked,
  parkourBounds,
  parkourJumps,
  parkourLevel,
  parkourMove,
  parkourObstacleZ,
  parkourObstacles,
  parkourStart,
} from '../src/parkour.ts'

for (const id of ['skyrail', 'magma'] as const) {
  test(id + ' has two separated decks, open edges and safe full-field restarts', () => {
    const g = new Game(8, false, false, 0, 1, 'parkour', id)
    const o = g.objective!
    assert(o.kind === 'parkour')
    const fork = id === 'skyrail' ? 315 : 930
    const left = parkourBounds(fork, -1, id),
      right = parkourBounds(fork, 1, id)
    assert(left[1] < right[0])
    assert(Math.abs(parkourLevel(fork, left[1], id) - parkourLevel(fork, right[0], id)) > 20)
    const bike = g.bikes[0]
    for (const z of [left[0] - 1, 0, right[1] + 1]) {
      bike.p.set(fork, 0, z)
      assert(parkourBlocked(bike, 0, id))
    }
    for (const [section, x] of checkpoints.entries()) {
      o.passed.fill(section)
      for (const b of g.bikes) {
        parkourStart(b, g.bikes.length, o, id)
        assert.equal(b.p.x, x)
        assert.equal(parkourBlocked(b, 0, id), false)
        assert(b.old.equals(b.p))
      }
      assert.equal(new Set(g.bikes.map((b) => b.p.z)).size, g.bikes.length)
    }
  })
  test(id + ' requires speed across each chasm', () => {
    for (const [lip, landing] of parkourJumps(id))
      for (const speed of [12, 54]) {
        const b = new Game(2, false, false, 0, 0, 'parkour', id).bikes[0]
        b.speed = speed
        b.p.set(lip - 0.1, parkourLevel(lip - 0.1, 0, id), 0)
        let flew = false,
          crash = false
        for (let tick = 0; tick < 100; tick++) {
          parkourMove(b, 1, id)
          flew ||= b.air
          crash = parkourBlocked(b, tick, id)
          if (crash || (flew && !b.air)) break
        }
        assert(flew)
        assert.equal(crash, speed === 12)
        if (!crash) assert(b.p.x >= landing && !b.air && b.p.y === 0)
      }
  })
  test(id + ' obstacles share collision and visual positions', () => {
    const g = new Game(2, false, false, 0, 0, 'parkour', id)
    const b = g.bikes[0],
      scene = new Scene(),
      draw = parkourScene(scene, { value: 0 })
    for (const tick of [1, 80, 125]) {
      g.tick = tick
      draw(g, b)
      const group = scene.children[0]
      const columns = group.children.at(-1)!
      assert('instanceMatrix' in columns)
      const data = columns.instanceMatrix as { array: ArrayLike<number> }
      parkourObstacles(id).forEach((p, i) => {
        const z = parkourObstacleZ(p, tick)
        assert(Math.abs(data.array[16 * i + 14] - z) < 0.0001)
        b.p.set(p.x, parkourLevel(p.x, z, id), z)
        assert(parkourBlocked(b, tick, id))
      })
    }
    assert.equal(scene.children.length, 1)
    draw(new Game(), b)
    assert.equal(scene.children[0].visible, false)
  })
  test(id + ' bots clear all checkpoints through a full race', () => {
    for (const skill of [0, 1, 2]) {
      const g = new Game(skill === 1 ? 8 : 2, true, false, 0, skill, 'parkour', id)
      g.bikes[0].bot = true
      g.skill = skill
      while (g.status !== 'over' && g.elapsed < 6300) g.step()
      assert.equal(g.status, 'over')
      assert.equal(Math.max(...g.score), checkpoints.length - 1)
      assert(g.stats.some((s) => s.flight > 0))
    }
  })
}
