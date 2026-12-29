import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Key } from '../src/sim.ts'
import { RideInput } from '../src/touch.ts'
import { roomCode, readyMessage } from '../src/invites.ts'
import { play } from '../worker/rooms.ts'
// @ts-expect-error The preview shim uses the Node built-in SQLite driver.
import { database } from '../scripts/local-db.mjs'

test('Multitouch steering and throttle survive independent releases and keyboard overlap', () => {
  const sent: number[] = []
  const input = new RideInput((keys) => sent.push(keys))
  input.hold(11, Key.left)
  input.hold(12, Key.gas)
  input.hold(13, Key.boost)
  input.hold(13, 0)
  input.hold('KeyW', Key.gas)
  input.hold(12, 0)
  input.hold(12, 0) // lostpointercapture after pointerup
  input.hold(11, 0)
  input.hold('ArrowUp', Key.gas)
  input.hold('KeyW', 0)
  input.reset()
  input.hold('ArrowUp', 0)
  assert.deepEqual(sent, [
    Key.left,
    Key.left | Key.gas,
    Key.left | Key.gas | Key.boost,
    Key.left | Key.gas,
    Key.gas,
    0,
  ])
})

test('Pasted room links work only on the game origin, and only the room code survives', () => {
  const site = 'https://example.test'
  for (const value of [' abcdef02 ', 'AbCd ef02', 'abcd-ef02', site + '/?room=abcdEf02&extra=x']) {
    assert.equal(roomCode(value, site), 'ABCDEF02')
  }
  for (const value of [
    '',
    '1234',
    'ABCDEFGH',
    site + '.other.test/?room=abcdef02',
    'https://other.test/?room=abcdef02',
    site + '/path?room=abcdef02',
  ]) {
    assert.equal(roomCode(value, site), '')
  }
})

test('A host can switch apps to send a private invite without losing their room', async () => {
  const db = database()
  const host = await play(db, { type: 'create', count: 2, name: 'Fox' }, 100000)
  const { code, ticket } = host
  assert.match(readyMessage(host), /Invite 1 more rider/)
  await play(db, { type: 'ready', code, ticket, action: 'host-ready' }, 100100)
  const guest = await play(db, { type: 'join', code, name: 'Wolf' }, 145000)
  assert.equal(guest.players.length, 2)
  assert.equal(guest.players[0].ready, false)
  assert.match(readyMessage(guest), /Choose Ready up/)
  const waiting = await play(db, { type: 'ready', code, ticket: guest.ticket, action: 'guest-ready' }, 145100)
  assert.equal(waiting.type, 'lobby')
  assert.match(readyMessage(waiting), /Waiting for 1 rider/)
  const back = await play(db, { type: 'resume', code, ticket }, 145200)
  assert.equal(back.id, host.id)
  assert.equal(back.host, host.id)
  const start = await play(db, { type: 'ready', code, ticket, action: 'host-back' }, 145300)
  assert.equal(start.type, 'match')
  assert.deepEqual(start.names, ['Fox', 'Wolf'])
  assert.equal((await play(db, { type: 'resume', code, ticket }, 165301)).type, 'error')
})

test('The private waiting grace period protects a background poll and expires abandoned rooms', async () => {
  const db = database()
  const { code, ticket } = await play(db, { type: 'create', count: 2 }, 100000)
  assert.equal((await play(db, { type: 'poll', code, ticket, keys: 0, boost: 0 }, 180000)).type, 'lobby')
  assert.equal((await play(db, { type: 'resume', code, ticket }, 270001)).type, 'error')
  assert.equal((await play(db, { type: 'join', code }, 270002)).type, 'error')
  const queued = await play(db, { type: 'queue', count: 2 }, 300000)
  assert.equal(
    (await play(db, { type: 'resume', code: queued.code, ticket: queued.ticket }, 320001)).type,
    'error',
  )
})
