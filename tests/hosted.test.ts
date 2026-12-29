import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../src/sim.ts'
import { play, saveGame, loadGame } from '../worker/rooms.ts'
// @ts-expect-error The preview shim uses the Node built-in SQLite driver.
import { database } from '../scripts/local-db.mjs'
import { snapshot } from '../src/network.ts'

test('Checkpoints restore each mode including airborne motion, bot control and trails', () => {
  for (const format of ['ctf', 'race', undefined] as const)
    for (const teams of format ? [0] : [0, 4]) {
      const game = new Game(8, true, !format && !teams, teams, 99, format)
      game.bikes[0].bot = true
      game.status = 'race'
      for (let i = 0; i < 380; i++) game.step()
      const rebuilt = loadGame(saveGame(game))
      for (let i = 0; i < 120; i++) {
        game.step()
        rebuilt.step()
      }
      assert.equal(JSON.stringify(snapshot(rebuilt, 0)), JSON.stringify(snapshot(game, 0)))
    }
})
test('Private HTTPS room, input, pause recovery, rematch, team switch and bot fill', async () => {
  const db = database()
  let now = 100000
  const a = await play(db, { type: 'create', count: 4, format: 'ctf' }, now)
  const b = await play(db, { type: 'join', code: a.code }, now)
  assert.ok(a.ticket && b.ticket && a.ticket !== b.ticket)
  assert.equal(a.id, 0)
  assert.equal(b.id, 1)
  assert.ok(!JSON.stringify(b).includes(a.ticket))
  const send = (user: any, data: object = {}) =>
    play(db, { type: 'poll', code: a.code, ticket: user.ticket, ...data }, now)
  assert.equal((await send({ ticket: '9'.repeat(32) })).type, 'error')
  assert.equal((await send(b, { type: 'side', action: 'side' })).id, 2)
  assert.equal((await send(b, { type: 'side', action: 'side2' })).id, 1)
  assert.equal((await send(b, { type: 'fill', action: 'bad' })).fill, false)
  await send(a, { type: 'fill', action: 'fill' })
  const both = await Promise.all([
    send(a, { type: 'ready', action: 'a' }),
    send(b, { type: 'ready', action: 'b' }),
  ])
  assert.ok(both.some((m) => m.type === 'match'))
  assert.equal((await play(db, { type: 'join', code: a.code }, now)).type, 'error')
  for (let i = 0; i < 60; i++) {
    now += 60
    const states = await Promise.all([send(a, { keys: 9, boost: 0 }), send(b, { keys: 5, boost: 0 })])
    assert.equal(JSON.stringify(states[0].frame), JSON.stringify(states[1].frame))
  }
  const v = await send(a)
  assert.equal(v.frame.status, 'race')
  assert.equal(v.frame.bikes[0].keys, 9)
  assert.equal(v.frame.bikes[1].keys, 5)
  assert.deepEqual(
    v.frame.bikes.map((b: any) => b.bot),
    [false, false, true, true],
  )
  for (let i = 0; i < 12; i++) {
    now += 300
    await send(a, { keys: 1, boost: 1 })
  }
  assert.ok((await send(a)).frame.bikes[1].bot)
  assert.equal((await send(b, { type: 'resume' })).frame.full, true)
  now += 100
  assert.equal((await send(b, { keys: 4, boost: 0 })).frame.bikes[1].bot, false)
  // Drive the final CTF deadline through the same persistence path.
  const endGame = new Game(4, true, false, 0, 123, 'ctf')
  endGame.status = 'race'
  endGame.tick = endGame.elapsed = 10799
  await db.prepare('UPDATE rides SET race=? WHERE code=?').bind(saveGame(endGame), a.code).run()
  for (let i = 0; i < 7; i++) {
    now += 450
    await send(a)
  }
  assert.equal((await send(b)).frame.status, 'over')
  await send(a, { type: 'ready', action: 'next' })
  const rematch = await send(b, { type: 'ready', action: 'next' })
  assert.equal(rematch.match, 2)
  assert.equal(rematch.frame.tick, 0)
  assert.equal(rematch.frame.status, 'ready')
  assert.equal((await send(b, { type: 'leave' })).type, 'left')
  assert.equal((await send(a, { type: 'leave' })).type, 'left')
  assert.equal((await send(b)).type, 'error')
})
test('Public queues match only the same rules and expire abandoned seats', async () => {
  const db = database()
  const req = { type: 'queue', count: 2, threeLives: true }
  const first = await play(db, req, 40000)
  const other = await play(db, { ...req, threeLives: false }, 40000)
  assert.notEqual(other.code, first.code)
  const second = await play(db, req, 40001)
  assert.equal(second.code, first.code)
  assert.equal(second.frame.status, 'ready')
  const late = await play(db, { type: 'resume', code: second.code, ticket: second.ticket }, 65000)
  assert.equal(late.type, 'error')
  assert.equal((await play(db, { type: 'create', count: 7, teams: 2 }, 65000)).type, 'error')
})

test('Riders joining the same public queue at once share a room', async () => {
  const db = database()
  const entries = await Promise.all(
    Array.from({ length: 8 }, () => play(db, { type: 'queue', count: 8, format: 'race' }, 90000)),
  )
  assert.equal(new Set(entries.map((m) => m.code)).size, 1)
  assert.equal(new Set(entries.map((m) => m.id)).size, 8)
  assert.equal(entries.filter((m) => m.type === 'match').length, 1)
})

test('Reloading a private lobby restores the original seat without losing the guest', async () => {
  const db = database()
  const a = await play(db, { type: 'create', count: 2 }, 10000)
  const b = await play(db, { type: 'join', code: a.code }, 16000)
  const restored = await play(db, { type: 'resume', code: a.code, ticket: a.ticket }, 29000)
  assert.equal(restored.id, a.id)
  assert.equal(restored.host, a.id)
  assert.equal(restored.players.length, 2)
  const later = await play(db, { type: 'poll', code: b.code, ticket: b.ticket }, 31000)
  assert.equal(later.players.length, 2)
  assert.equal(later.host, a.id)
})
