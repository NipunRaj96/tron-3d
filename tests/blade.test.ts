import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../src/sim.ts'
import {
  BOOST,
  DEFENDER_SPEED,
  RUNNER_SPEED,
  BLADE_FINISH,
  BLADE_TIME,
  DECK,
  FIRE,
  isRunner,
  LOCK_TIME,
  onDeck,
  RAMP,
  ramps,
  ROUNDS,
  shelters,
} from '../src/blade.ts'
import { snapshot, receive } from '../src/network.ts'
import { Replay } from '../src/replay.ts'
import { saveGame, loadGame } from '../worker/rooms.ts'

// An odd seed makes team 1 run first. Bikes 1, 3, 5 and 7 are the runners.
function create(n = 4, seed = 1) {
  const g = new Game(n, false, false, 0, seed, 'blade')
  const o = g.objective
  assert(o?.kind === 'blade')
  g.status = 'race'
  return { g, o }
}
function run(g: Game, ticks: number) {
  for (let i = 0; i < ticks && g.status === 'race'; i++) g.step()
}
test('Roles start at random and swap every round for six rounds', () => {
  assert.notEqual(create(2, 1).o.runners, create(2, 2).o.runners)
  const { g } = create(2)
  const roles: number[] = []
  for (let round = 0; round < ROUNDS; round++) {
    const o = g.objective
    assert(o?.kind === 'blade')
    assert.equal(o.round, round)
    roles.push(o.runners)
    assert.equal(g.bikes.find((b) => isRunner(b, o))!.p.y, DECK)
    g.status = 'race'
    // Defenders win on time, so each team wins the rounds it defends.
    g.tick = BLADE_TIME - 1
    g.step()
    assert.equal(g.winner, 1 - o.runners)
    while (String(g.status) === 'end') g.step()
  }
  assert.deepEqual(roles, [1, 0, 1, 0, 1, 0])
  assert.equal(g.status, 'over')
  assert.deepEqual(g.score, [3, 3])
  assert.equal(g.winner, -1)
})
test('A defender jumps the bridge from a ramp and leaves a wall that only stops runners', () => {
  const { g } = create(4)
  const [jumper, runner, mate, other] = g.bikes
  const r = ramps[4]
  jumper.p.set(r.x, 0, r.side * (RAMP.foot + 14))
  jumper.d.set(0, 0, -r.side)
  jumper.speed = 44
  jumper.keys = 1
  runner.p.set(r.x - 25, DECK, 0)
  mate.p.set(0, 0, 100)
  other.p.set(-400, DECK, 0)
  let flew = false
  for (let i = 0; i < 130; i++) {
    g.step()
    flew ||= jumper.air && Math.abs(jumper.p.z) < 5 && jumper.p.y > DECK
  }
  assert(flew && jumper.alive && jumper.p.z * r.side < -RAMP.lip, 'cleared the bridge')
  const wall = jumper.trail.filter((q) => q.p.y === DECK && Math.abs(q.p.z) < 9)
  assert(wall.length > 5)
  runner.speed = 40
  runner.keys = 1
  run(g, 90)
  assert(!runner.alive)
  assert.equal(g.stats[jumper.id].kos, 1)
  // The wall is gone within four seconds.
  run(g, 240)
  assert(!jumper.trail.some((q) => q.p.y === DECK && Math.abs(q.p.z) < 9))
})
test('Runners ride at 80, defenders and runners who have crossed at 120', () => {
  const { g, o } = create(2)
  const [defender, runner] = g.bikes
  const top = () => {
    runner.p.set(-420, DECK, 0)
    defender.p.set(-420, 0, 100)
    for (const b of [runner, defender]) b.d.set(1, 0, 0)
    runner.keys = defender.keys = 1
    run(g, 150)
    return [runner, defender].map((b) => Math.round(b.speed * 3.6))
  }
  runner.speed = defender.speed = 69
  assert.deepEqual(top(), [80, 120])
  o.done = [1]
  assert.deepEqual(top(), [120, 120])
  runner.keys = 17
  run(g, 25)
  assert(runner.speed > DEFENDER_SPEED * 1.1 && runner.speed <= DEFENDER_SPEED * BOOST + 0.01)
  assert(RUNNER_SPEED < DEFENDER_SPEED)
})
test('A jump at any speed lays its light flat on the whole width of the platform', () => {
  for (const speed of [6, 18, 33]) {
    const { g } = create(2)
    const b = g.bikes[0],
      r = ramps[4]
    g.bikes[1].p.set(-400, DECK, 0)
    b.p.set(r.x, 0, r.side * (RAMP.foot + 1))
    b.d.set(0, 0, -r.side)
    b.speed = speed
    let high = 0
    for (let i = 0; i < 400 && b.p.z * r.side > -RAMP.lip - 1; i++) {
      // Steering must not turn a crossing into a ride along the bridge.
      b.keys = (b.speed < speed ? 1 : 0) | (b.air ? 8 : 0)
      g.step()
      if (Math.abs(b.p.z) < 10) high = Math.max(high, b.p.y)
    }
    assert(high < DECK + 0.4, speed + ' m/s flew ' + high)
    const light = b.trail.filter((q) => Math.abs(q.p.z) <= 10)
    assert(light.length > 3 && light.every((q) => q.p.y === DECK && Math.abs(q.p.x - r.x) < 3))
    assert(Math.min(...light.map((q) => q.p.z)) < -7 && Math.max(...light.map((q) => q.p.z)) > 7)
  }
})
test('Shelters hold runners in and keep defenders out', () => {
  const { g, o } = create(2)
  const [defender, runner] = g.bikes
  runner.p.set(shelters[1] - 12, DECK, 0)
  runner.d.set(0.6, 0, 0.8)
  runner.speed = 40
  runner.keys = 1
  defender.p.set(400, 0, 100)
  for (let i = 0; i < 25; i++) {
    g.step()
    assert(onDeck(runner))
  }
  defender.p.set(shelters[1] - 30, DECK, 0)
  defender.d.set(1, 0, 0)
  defender.speed = 40
  defender.keys = 1
  run(g, 60)
  assert(!isRunner(defender, o) && defender.p.x < shelters[1] - 15)
})
test('A runner who falls survives, and can ride a ramp back up', () => {
  const { g } = create(2)
  const [defender, runner] = g.bikes
  defender.p.set(500, 0, 110)
  runner.p.set(-300, DECK, 8)
  runner.d.set(0.5, 0, 0.86)
  runner.speed = 25
  run(g, 110)
  assert(runner.alive && runner.p.y === 0)
  const r = ramps[4]
  runner.p.set(r.x, 0, r.side * (RAMP.foot + 8))
  runner.d.set(0, 0, -r.side)
  runner.speed = 18
  runner.keys = 1
  for (let i = 0; i < 200 && !(onDeck(runner) && !runner.air); i++) {
    runner.keys = runner.speed > 21 ? 0 : 1
    g.step()
  }
  assert(onDeck(runner) && !runner.air)
})
test('A bike nudged off the bridge from a standstill lands facing somewhere and rides on', () => {
  const { g } = create(2)
  const runner = g.bikes[1]
  g.bikes[0].p.set(500, 0, 110)
  runner.p.set(-300, DECK, 9.9)
  runner.push.set(0, 0, 9)
  run(g, 90)
  assert.equal(runner.p.y, 0)
  assert(Math.abs(runner.d.length() - 1) < 1e-6)
  const from = runner.p.clone()
  runner.keys = 1
  run(g, 60)
  assert(runner.p.distanceTo(from) > 8)
})
test('A bike shoved inside a ramp comes out', () => {
  const { g } = create(2)
  const b = g.bikes[0],
    r = ramps[4]
  g.bikes[1].p.set(-400, DECK, 0)
  b.p.set(r.x + 1, 0, r.side * (RAMP.lip + 1.5))
  b.old.copy(b.p)
  b.d.set(1, 0, 0)
  run(g, 3)
  assert(b.p.z * r.side < RAMP.lip)
})
test('A ramp never turns the bike, so a rough approach still jumps', () => {
  const r = ramps[4]
  for (const degrees of [-25, -10, -3, 3, 10, 25]) {
    const { g } = create(2)
    const b = g.bikes[0],
      a = (degrees * Math.PI) / 180
    g.bikes[1].p.set(-400, DECK, 0)
    b.p.set(r.x - Math.tan(a) * 16, 0, r.side * (RAMP.foot + 6))
    b.d.set(Math.sin(a), 0, -r.side * Math.cos(a))
    b.speed = 32
    b.keys = 1
    const heading = Math.atan2(b.d.x, -b.d.z)
    while (!b.air && g.tick < 200) g.step()
    assert(b.p.y > DECK - 0.8 && Math.abs(b.p.x - r.x) < RAMP.half + 2, degrees + ' degrees slid off')
    assert(Math.abs(Math.atan2(b.v.x, -b.v.z) - heading) < 0.03, 'ramp steered the bike')
    while (b.air) g.step()
    assert(b.p.z * r.side < -RAMP.lip, degrees + ' degrees fell short')
  }
})
test('Every runner home gets missiles, which need a two second lock and a button', () => {
  const { g, o } = create(4)
  const [foe, first, spare, second] = g.bikes
  spare.p.set(BLADE_FINISH + 10, 0, -90)
  foe.p.set(BLADE_FINISH + 10, 0, 90)
  for (const [b, x] of [
    [first, 1],
    [second, 6],
  ] as const) {
    b.p.set(BLADE_FINISH - x, DECK, x)
    b.speed = 30
    b.keys = 1
  }
  run(g, 25)
  assert.deepEqual(o.done, [1, 3])
  // No shooting from the safety of the bridge.
  first.keys = second.keys = FIRE
  first.speed = second.speed = 0
  run(g, LOCK_TIME + 5)
  assert.equal(o.shots.length, 0)
  for (const [b, side] of [
    [first, 1],
    [second, -1],
  ] as const) {
    b.p.set(BLADE_FINISH + 10, 0, 30 * side)
    b.d.set(0, 0, side)
    b.air = false
    b.keys = FIRE
  }
  run(g, LOCK_TIME - 5)
  assert.equal(o.shots.length, 0)
  first.keys = second.keys = 0
  run(g, 20)
  assert.equal(o.shots.length, 0)
  first.keys = second.keys = FIRE
  run(g, 2)
  assert.deepEqual(o.shots.map((s) => [s.by, s.target]).sort(), [
    [1, 0],
    [3, 2],
  ])
  run(g, 90)
  assert(!foe.alive && !spare.alive)
  assert.equal(g.winner, 1)
  assert.deepEqual([g.stats[1].kos, g.stats[3].kos], [1, 1])
})
test('Round state survives a snapshot, a replay and a restored room', () => {
  const { g, o } = create(8)
  o.done = [5, 1]
  o.targets[5] = 0
  g.step()
  const replay = new Replay(8)
  replay.record(g)
  const copy = create(8).g
  receive(copy, snapshot(g, 0))
  for (const other of [copy, loadGame(saveGame(g)), replay.read(g.tick)]) {
    const state = other.objective
    assert(state?.kind === 'blade')
    assert.equal(state.since.length, o.since.length)
    assert.deepEqual(state.done, [5, 1])
    assert.equal(state.runners, 1)
  }
})
test('Bots finish every match size, and neither role always wins', () => {
  // A long chase may run out the clock, but not often.
  let late = 0
  for (const n of [2, 4, 8]) {
    const wins = [0, 0]
    for (let seed = 0; seed < 5; seed++) {
      const { g } = create(n, seed * 7919 + (seed >> 1))
      for (const b of g.bikes) b.bot = true
      while (g.status !== 'over') {
        const before = g.status,
          o = g.objective
        g.step()
        if (before !== 'race' || g.status !== 'end' || o?.kind !== 'blade') continue
        wins[Number(g.winner === o.runners)]++
        late += Number(g.tick >= o.until)
      }
      assert.equal(g.score[0] + g.score[1], ROUNDS)
    }
    assert(Math.min(...wins) >= 3, n + ' riders: ' + wins.join('-'))
  }
  assert(late < 9, late + ' of 90 rounds ran out of time')
})
