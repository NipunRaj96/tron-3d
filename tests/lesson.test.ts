import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game, Key } from '../src/sim.ts'
import { FirstRide, crashTip, steadyCamera } from '../src/lesson.ts'

test('The first ride stays put while reading and progresses only on successful actions', () => {
  const g = new Game(1)
  const lesson = new FirstRide(g)
  const rider = g.bikes[0]
  const spawn = rider.p.clone()
  function play(input: number, ticks: number) {
    rider.keys = input
    let completed = 0
    for (let i = 0; i < ticks; i++) completed += Number(lesson.advance())
    return completed
  }
  play(0, 900)
  play(Key.left, 40)
  assert.equal(g.tick, 0)
  assert.equal(lesson.step, 0)
  assert.deepEqual(rider.p, spawn)
  play(Key.gas, 60)
  assert.equal(lesson.step, 1)
  assert.ok(rider.p.x > spawn.x)
  play(Key.left | Key.right, 5)
  assert.equal(lesson.step, 1)
  play(Key.right, 10)
  assert.equal(lesson.step, 2)
  play(Key.boost, 1)
  assert.ok(rider.cooldown)
  play(Key.brake, 60)
  assert.equal(lesson.step, 3)
  assert.equal(rider.cooldown, 0)
  assert.equal(play(Key.boost, 1), 0)
  assert.equal(lesson.step, 4)
  assert.equal(play(0, 75), 1)
  assert.equal(lesson.complete, true)
  assert.equal(play(Key.gas | Key.left, 750), 0)
  assert.ok(rider.alive && rider.trail.length > 0)
  assert.equal(g.crashes.length, 0)
})

test('Only the first ride can ignore a self-crossing. Ordinary Free Ride and matches stay lethal', () => {
  const regular = new Game(1)
  regular.status = 'race'
  regular.bikes[0].keys = Key.gas | Key.left
  for (let t = 0; t < 320; ++t) regular.step()
  assert.equal(regular.status, 'end')
  assert.match(crashTip(regular, 0), /your trail/)
  const match = new Game(2, false, true)
  assert.throws(() => new FirstRide(match), /solo practice/)
  assert.equal(match.lesson, false)
  match.status = 'race'
  match.bikes[0].keys = Key.gas | Key.left
  for (let t = 0; t < 320; ++t) match.step()
  assert.ok(match.bikes[0].respawn > 0)
  assert.match(crashTip(match, 0), /your trail/)
})

test('Respawn guidance uses the latest crash for this rider and clears on return', () => {
  const g = new Game(2, false, false, 0, 8, 'race')
  g.bikes[0].respawn = 180
  g.crashes.push({ at: 1, victim: 0, owner: 1 }, { at: 2, victim: 1, owner: 1 })
  assert.match(crashTip(g, 0), /rival/)
  g.crashes.push({ at: 6, victim: 0, owner: -2 })
  assert.match(crashTip(g, 0), /barrier/)
  g.bikes[0].respawn = 0
  assert.equal(crashTip(g, 0), '')
})

test('Steady camera uses system motion preference until the player chooses an override', () => {
  assert.equal(steadyCamera(null, true), true)
  assert.equal(steadyCamera(null, false), false)
  assert.equal(steadyCamera('off', true), false)
  assert.equal(steadyCamera('on', false), true)
})

test('A quick touch between frames starts the lesson, releases cleanly and respects pause', () => {
  const g = new Game(1)
  const lesson = new FirstRide(g)
  lesson.press(Key.gas)
  lesson.clear()
  lesson.advance()
  assert.equal(lesson.step, 0)
  lesson.press(Key.gas)
  lesson.advance()
  assert.equal(lesson.step, 1)
  assert.equal(g.bikes[0].keys, 0)
  lesson.press(Key.left)
  lesson.advance()
  assert.equal(lesson.step, 2)
  assert.equal(g.bikes[0].keys, 0)
})
