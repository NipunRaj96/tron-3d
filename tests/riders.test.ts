import { test } from 'node:test'
import assert from 'node:assert/strict'
import { riderName, assignName, lineup, visibleName } from '../src/riders.ts'
import { Game } from '../src/sim.ts'
import { board, feed, callsign } from '../src/results.ts'
import { play } from '../worker/rooms.ts'
// @ts-expect-error The preview shim uses the Node built-in SQLite driver.
import { database } from '../scripts/local-db.mjs'
test('Names support international characters, enforce a limit and avoid markup and reserved labels', () => {
  assert.equal(riderName('  Zoë  雷   '), 'Zoë 雷')
  assert.equal(riderName('निपुण'), 'निपुण')
  assert.equal(riderName('ＡＢＣ'), 'ABC')
  assert.equal(riderName(['test']), '')
  for (const bad of ['BOT', 'You', 'Pilot 3', '\u200b', '<>']) assert.equal(riderName(bad), '')
  const full = 'abcdefghijklmnop'
  assert.equal(riderName(full + 'xx'), full)
  assert.equal(assignName(full, [{ id: 1, name: full.toUpperCase() }]), 'abcdefghijklmn 2')
  assert.equal(
    assignName('Rio', [
      { id: 0, name: 'rio' },
      { id: 1, name: 'Rio 2' },
    ]),
    'Rio 3',
  )
  assert.deepEqual(
    lineup(3, [
      { id: 2, name: 'Kim' },
      { id: 0, name: 'Luna' },
    ]),
    ['Luna', '', 'Kim'],
  )
})
test('Standings, spectator and crash labels resolve the same rider and isolate untrusted names', () => {
  const game = new Game(2, false)
  const names = ['Tala', '<img src=x>']
  game.crashes.push({ at: 1, owner: 0, victim: 1 })
  assert.equal(callsign(0, 0, 2, names), 'Tala')
  for (const html of [board(game, 0, names), feed(game, 0, names)]) {
    assert.ok(html.includes('Tala') && html.includes('img srcx'))
    assert.ok(!html.includes('<img'))
  }
  assert.ok(board(game, 0, names).includes('YOU'))
  assert.ok(board(game, 0).includes('YOU'))
})
test('Hide other riders keeps the assigned local name and uses numbered labels for every other seat', () => {
  const roster = ['Kite', 'Nova 2', 'Nova', '']
  const display = (id: number, hide: boolean) => roster.map((name, seat) => visibleName(name, seat, id, hide))
  assert.deepEqual(display(1, false), roster)
  const masked = display(1, true)
  assert.deepEqual(masked, ['', 'Nova 2', '', ''])
  assert.deepEqual(display(2, true), ['', '', 'Nova', ''])
  assert.equal(visibleName('<b>Nova!</b>', 2, 2, true), 'bNovab')
  const game = new Game(4, false)
  game.crashes.push({ at: 1, owner: 0, victim: 1 })
  for (const html of [board(game, 1, masked), feed(game, 1, masked)]) {
    assert.ok(html.includes('Nova 2'))
    assert.ok(!html.includes('Kite'))
    assert.ok(html.includes(callsign(0, 1, 2)))
  }
  assert.equal(callsign(1, 1, 2, masked), 'Nova 2')
  assert.equal(callsign(2, 1, 2, masked), callsign(2, 1, 2))
  assert.equal(callsign(3, 3, 2, display(3, true)), 'YOU')
})
test('Lobby edits, duplicate names, seat changes, reconnection and active match identity', async () => {
  const db = database(),
    now = 70000
  const a = await play(db, { type: 'create', count: 4, name: 'Nova' }, now)
  const b = await play(db, { type: 'join', code: a.code, name: 'Nova' }, now)
  assert.deepEqual(
    b.players.map((p: any) => p.name),
    ['Nova', 'Nova 2'],
  )
  let step = 0
  const action = (actor: any, type: string, name?: string) =>
    play(db, { type, name, code: a.code, ticket: actor.ticket, action: 'step' + ++step }, now + step * 100)
  await action(b, 'ready')
  const changed = await action(b, 'name', 'Éclair')
  assert.equal(changed.players[1].ready, false)
  assert.equal((await action(b, 'side')).id, 2)
  await action(a, 'fill')
  await action(a, 'ready')
  const started = await action(b, 'ready')
  assert.deepEqual(started.names, ['Nova', '', 'Éclair', ''])
  assert.deepEqual((await action(b, 'name', 'Boost')).names, started.names)
  assert.deepEqual((await action(b, 'resume')).names, started.names)
  const delta = await play(db, { type: 'poll', ticket: a.ticket, code: a.code, match: 1 }, now + 1200)
  assert.equal(delta.names, undefined)
  assert(!JSON.stringify(delta.frame).includes('Nova'))
})
