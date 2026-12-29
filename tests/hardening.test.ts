import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker/index.ts'
import { MAX_BYTES, sameOrigin, validMessage } from '../worker/security.ts'
import { play } from '../worker/rooms.ts'
// @ts-expect-error Local preview uses the Node built-in SQLite driver.
import { database } from '../scripts/local-db.mjs'

const origin = 'https://game.example'
const create = JSON.stringify({ type: 'create', count: 2 })
function request(body: string, headers: Record<string, string> = {}) {
  return new Request(origin + '/play', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json; charset=utf-8', ...headers },
    body,
  })
}

test('Browser origin checks apply to both channels and allow local non-browser clients', async () => {
  assert.ok(sameOrigin(origin))
  assert.ok(sameOrigin(origin, origin, 'same-origin'))
  const env = { DB: database() }
  for (const source of ['null', 'https://other.example', origin + ':8080']) {
    assert.equal(sameOrigin(origin, source), false)
    assert.equal((await worker.fetch(request(create, { origin: source }), env)).status, 403)
  }
  assert.equal((await worker.fetch(request(create, { 'sec-fetch-site': 'cross-site' }), env)).status, 403)
  assert.equal((await worker.fetch(request(create, { 'content-type': 'text/plain' }), env)).status, 415)
  assert.equal((await worker.fetch(request('{'), env)).status, 400)
  assert.equal((await worker.fetch(new Request(origin + '/play'), env)).status, 405)
})

test('Room requests have a byte limit independent of Content-Length, and responses stay private', async () => {
  const env = { DB: database() }
  const oversized = request(JSON.stringify({ type: 'create', count: 2, name: '星'.repeat(MAX_BYTES / 3) }))
  assert.equal(oversized.headers.get('content-length'), null)
  assert.equal((await worker.fetch(oversized, env)).status, 413)
  const allowed = await worker.fetch(request(create.padEnd(MAX_BYTES)), env)
  assert.equal(allowed.status, 200)
  assert.equal(allowed.headers.get('cache-control'), 'no-store')
  assert.equal(allowed.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(allowed.headers.get('x-content-type-options'), 'nosniff')
  assert.match(allowed.headers.get('content-security-policy')!, /script-src 'self'/)
  const payload = await allowed.json()
  assert.equal(payload.type, 'lobby')
  assert.ok(payload.ticket)
  assert.ok(!JSON.stringify(payload.players).includes(payload.ticket))
})

test('Invalid commands and partial control updates are rejected before any database access', async () => {
  const db = {
    prepare(): never {
      throw Error('unexpected database access')
    },
  }
  const seat = { code: 'A1234567', ticket: 'a'.repeat(32) }
  for (const message of [
    { type: 'unknown' },
    { type: 'key', keys: 0 },
    { type: 'ready', action: '' },
    { type: 'name', action: 'a'.repeat(49) },
    { type: 'side', team: 8, action: 'edit' },
    { type: 'poll', keys: 1 },
    { type: 'poll', boost: 1 },
    { type: 'poll', keys: 32, boost: 0 },
    { type: 'poll', keys: 0, boost: -1 },
    { type: 'resume', keys: 0.5 },
  ]) {
    assert.equal((await play(db, { ...seat, ...message })).type, 'error')
  }
  assert.ok(validMessage({ type: 'key', keys: 31 }, false))
  assert.ok(!validMessage({ type: 'key', keys: -1 }, false))
  assert.ok(!validMessage({ type: 'poll' }, false))
})

test('Leaving a hosted room revokes the ticket even while another player stays', async () => {
  const db = database()
  const host = await play(db, { type: 'create', count: 2 })
  const guest = await play(db, { type: 'join', code: host.code })
  const seat = { code: host.code, ticket: host.ticket }
  assert.equal((await play(db, { ...seat, type: 'leave' })).type, 'left')
  assert.equal((await play(db, { ...seat, type: 'resume' })).type, 'error')
  const remaining = await play(db, { type: 'poll', code: host.code, ticket: guest.ticket })
  assert.equal(remaining.host, guest.id)
  assert.ok(!JSON.stringify(remaining).includes(host.ticket))
})

test('A rematch lobby discards the completed lineup and the departed rider’s credentials', async () => {
  const db = database()
  const host = await play(db, { type: 'create', count: 2, name: 'Pilot A' })
  const guest = await play(db, { type: 'join', code: host.code, name: 'Pilot B' })
  const ready = (ticket: string, action: string) => play(db, { type: 'ready', code: host.code, ticket, action })
  await ready(host.ticket, 'first')
  const start = await ready(guest.ticket, 'join')
  assert.deepEqual(start.names, ['Pilot A', 'Pilot B'])
  await db
    .prepare(
      "UPDATE rides SET room=json_set(room,'$.over',json('true')), race=json_set(race,'$.status','over') WHERE code=?",
    )
    .bind(host.code)
    .run()
  const seat = { code: host.code, ticket: guest.ticket }
  assert.equal((await play(db, { type: 'leave', ...seat })).type, 'left')
  const next = await ready(host.ticket, 'next')
  assert.equal(next.type, 'lobby')
  assert.deepEqual(
    next.players.map((p: { name: string }) => p.name),
    ['Pilot A'],
  )
  const row = await db.prepare('SELECT room, controls, race FROM rides WHERE code=?').bind(host.code).first()
  assert.equal(row.race, null)
  assert.ok(!JSON.stringify(row).includes('Pilot B'))
  assert.ok(!JSON.stringify(row).includes(guest.ticket))
})
