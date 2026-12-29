import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game, Key } from '../src/sim.ts'
import { RiderGoals } from '../src/goals.ts'
import { snapshot, receive } from '../src/network.ts'

function setup(saved = '{}') {
  const writes: string[] = []
  const store = {
    getItem: () => writes.at(-1) ?? saved,
    setItem: (_key: string, value: string) => {
      writes.push(value)
    },
  }
  return { goals: new RiderGoals(store), store, writes }
}

test('Competitive goals use the individual result, keep modes separate and store no identity', () => {
  const { goals, writes, store } = setup()
  const lives = new Game(4, false, true)
  lives.stats[0].kos = 7
  lives.stats[1].kos = 2
  lives.status = 'end'
  goals.observe(lives, 1)
  assert.equal(writes.length, 0)
  lives.status = 'over'
  goals.observe(lives, 1)
  goals.observe(lives, 1)
  assert.equal(writes.length, 1)
  assert.match(goals.summary(lives, 1), /New best/)
  goals.reset()
  lives.stats[1].kos = 1
  goals.observe(lives, 1)
  assert.equal(writes.length, 1)
  assert.doesNotMatch(goals.summary(lives, 1), /New best/)
  const rounds = new Game(2, false)
  rounds.stats[0].kos = 3
  rounds.status = 'over'
  goals.observe(rounds, 0)
  const capture = new Game(2, false, false, 0, 20, 'ctf')
  if (capture.objective?.kind !== 'ctf') throw Error('ctf')
  capture.status = 'over'
  capture.objective.captures[0] = 1
  capture.score[0] = 3
  goals.observe(capture, 0)
  const race = new Game(2, false, false, 0, 20, 'race')
  if (race.objective?.kind !== 'race') throw Error('race')
  race.objective.passed = [9, 24]
  race.status = 'over'
  goals.observe(race, 0)
  assert.deepEqual(JSON.parse(writes.at(-1)!), { lives: 2, rounds: 3, ctf: 1, race: 9 })
  assert.match(new RiderGoals(store).records(), /9 gates/)
})

test('Sumo counts only a rider’s own successful deadlines and sends them on reconnect', () => {
  const game = new Game(4, false, false, 2, 47)
  const { goals, writes } = setup()
  game.status = 'race'
  let dome = game.sumo!
  for (const b of game.bikes) b.p.set(dome.x + (b.id === 0 ? 70 : b.id * 5), 0, dome.z)
  game.tick = dome.deadline - 1
  game.step()
  assert.equal(game.bikes[0].alive, false)
  assert.equal(game.stats[1].domes, 1)
  dome = game.sumo!
  game.tick = dome.deadline - 1
  for (const b of game.bikes) b.p.set(dome.x + (b.id === 1 ? 0 : 80 + b.id * 6), 0, dome.z)
  game.step()
  assert.equal(game.stats[1].domes, 2)
  assert.equal(game.stats[0].domes ?? 0, 0)
  assert.equal(game.stats[2].domes, 1)
  const client = new Game(4, false, false, 2, 91)
  receive(client, JSON.parse(JSON.stringify(snapshot(game, 0))))
  client.status = 'over'
  goals.observe(client, 0)
  assert.equal(writes.length, 0)
  goals.observe(client, 1)
  assert.deepEqual(JSON.parse(writes.at(-1)!), { sumo: 2 })
})

test('Free Ride counts boost takeoffs once and resets the run on automatic restart', () => {
  const { goals, writes } = setup()
  const g = new Game(1, true)
  g.status = 'race'
  const b = g.bikes[0]
  for (let i = 0; i < 1000; i++) {
    g.step()
    goals.observe(g, 0)
  }
  assert.equal(writes.length, 0)
  b.air = true
  goals.observe(g, 0)
  b.boost = 10
  goals.observe(g, 0)
  assert.equal(writes.length, 0)
  for (let i = 0; i < 2; i++) {
    b.air = false
    goals.observe(g, 0)
    b.air = true
    goals.observe(g, 0)
    goals.observe(g, 0)
  }
  g.status = 'ready'
  goals.observe(g, 0)
  assert.match(goals.summary(g, 0), /0 boost jumps/)
  assert.deepEqual(JSON.parse(writes.at(-1)!), { practice: 2 })
  assert.equal(writes.length, 2)
  const real = new Game(1, true)
  real.status = 'race'
  // Save the first boost until the bike reaches the bank.
  for (let i = 0; i < 1800; i++) {
    const bike = real.bikes[0]
    const onBank = !bike.air && bike.d.y > 0.24 && bike.p.y > 0 && bike.speed > 18
    bike.keys = (bike.speed < 53 || bike.air ? Key.gas : 0) | (onBank ? Key.boost : 0)
    real.step()
    goals.observe(real, 0)
  }
  assert.ok(JSON.parse(writes.at(-1)!).practice >= 3)
})

test('Learning and bot control never earn a record, storage errors still allow play', () => {
  const { goals, writes } = setup('{"race":"<input>","sumo":-1}')
  const g = Object.assign(new Game(1, true), { lesson: true })
  g.status = 'race'
  g.bikes[0].air = true
  g.bikes[0].boost = 2
  goals.observe(g, 0)
  assert.equal(goals.summary(g, 0), '')
  assert.equal(writes.length, 0)
  assert.doesNotMatch(goals.records(), /<input>/)
  const bot = new Game(2, true)
  bot.status = 'over'
  bot.stats[1].kos = 1
  goals.observe(bot, 1)
  assert.equal(writes.length, 0)
  const privateMode = new RiderGoals({
    getItem() {
      throw Error()
    },
    setItem() {
      throw Error()
    },
  })
  bot.bikes[1].bot = false
  privateMode.observe(bot, 1)
  assert.match(privateMode.records(), /1 knockout/)
})

test('A second game tab keeps the best scores recorded by the first', () => {
  const { goals, store, writes } = setup()
  const other = new RiderGoals(store)
  const g = new Game(4, false, true)
  g.status = 'over'
  g.stats[0].kos = 4
  goals.observe(g, 0)
  g.stats[0].kos = 1
  other.observe(g, 0)
  assert.equal(writes.length, 1)
  assert.match(other.records(), /4 knockouts/)
  g.threeLives = false
  other.observe(g, 0)
  assert.deepEqual(JSON.parse(writes.at(-1)!), { lives: 4, rounds: 1 })
  assert.match(goals.records(), /1 knockout/)
})
