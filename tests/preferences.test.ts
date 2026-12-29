import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guardedStorage, inviteCode, savedSeat } from '../src/preferences.ts'

test('Blocked browser storage keeps settings local to the page', () => {
  const unavailable = () => {
    throw new Error('Storage disabled')
  }
  const first = guardedStorage(unavailable)
  const second = guardedStorage(unavailable)
  assert.equal(first.getItem('sound'), null)
  first.sound = 'off'
  assert.equal(first.getItem('sound'), 'off')
  first.setItem('lighting', 'night')
  assert.equal(first.lighting, 'night')
  assert.equal(second.sound, undefined)
  first.removeItem('sound')
  assert.equal(first.sound, undefined)
})

test('Failed writes and removals override stale values until the next successful write', () => {
  const data = new Map([['quality', 'auto']])
  let blocked = false
  const settings = guardedStorage(() => ({
    getItem(key) {
      return data.get(key) ?? null
    },
    setItem(key, value) {
      if (blocked) throw Error('Quota')
      data.set(key, value)
    },
    removeItem(key) {
      if (blocked) throw Error('Read only')
      data.delete(key)
    },
  }))
  settings.riderName = 'Luna'
  assert.equal(data.get('riderName'), 'Luna')
  blocked = true
  settings.removeItem('riderName')
  assert.equal(settings.getItem('riderName'), null)
  assert.equal(settings.quality, 'auto')
  settings.quality = 'high'
  assert.equal(settings.getItem('quality'), 'high')
  assert.equal(data.get('quality'), 'auto')
  blocked = false
  settings.setItem('quality', 'low')
  assert.equal(data.get('quality'), 'low')
  data.set('quality', 'auto')
  assert.equal(settings.quality, 'auto')
  settings.removeItem('riderName')
  assert.equal(data.has('riderName'), false)
})

test('Direct invites accept one eight-digit hexadecimal code', () => {
  assert.equal(inviteCode('?room=abCDef09&extra=ignored'), 'ABCDEF09')
  for (const value of [
    '',
    '?room=',
    '?room=12345678&room=98765432',
    '?room=xyz',
    '?room=123456789',
    '?room=1234-5678',
  ])
    assert.equal(inviteCode(value), '')
})

test('Seat recovery filters fields and discards incomplete or malformed reservations', () => {
  const tab = guardedStorage(() => {
    throw Error('No persistent storage')
  })
  const seat = { type: 'resume', code: 'ABCDEF09', ticket: 'a'.repeat(32) }
  for (const length of [32, 48]) {
    const saved = { ...seat, ticket: 'b'.repeat(length) }
    tab.setItem('reservedSeat', JSON.stringify({ ...saved, name: 'Ignored' }))
    assert.deepEqual(savedSeat(tab), saved)
  }
  for (const raw of [
    '{',
    'null',
    '[]',
    JSON.stringify({ ...seat, type: 'join' }),
    JSON.stringify({ ...seat, code: 'BAD' }),
    JSON.stringify({ ...seat, ticket: 'z'.repeat(32) }),
    JSON.stringify({ ...seat, ticket: 'a'.repeat(40) }),
    JSON.stringify({ ...seat, ticket: [seat.ticket] }),
    JSON.stringify({ ...seat, extra: ' '.repeat(256) }),
  ]) {
    tab.setItem('reservedSeat', raw)
    assert.equal(savedSeat(tab), undefined)
    assert.equal(tab.getItem('reservedSeat'), null)
  }
})
