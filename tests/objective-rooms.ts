import { WebSocket } from 'ws'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import type { Frame, Lobby } from '../src/network.ts'

const url = process.env.WS_URL || 'ws://localhost:3000/play'
const sockets: WebSocket[] = []
async function client() {
  const ws = new WebSocket(url)
  sockets.push(ws)
  const messages: any[] = []
  ws.on('message', (data) => messages.push(JSON.parse(data.toString())))
  await once(ws, 'open')
  return {
    send(m: object) {
      ws.send(JSON.stringify(m))
    },
    async next(type: string, test: (m: any) => boolean = () => true, timeout = 8000) {
      const until = Date.now() + timeout
      while (Date.now() < until) {
        const index = messages.findIndex((m) => m.type === type && test(m))
        if (index !== -1) return messages.splice(index, 1)[0]
        await new Promise((resolve) => setTimeout(resolve, 15))
      }
      throw Error('Timeout awaiting ' + type)
    },
    close() {
      ws.close()
    },
  }
}

async function queue() {
  const bad = await client()
  for (const extra of [{ format: '???' }, { format: 'race', teams: 2 }, { format: 'ctf', threeLives: true }]) {
    bad.send({ type: 'create', count: 4, ...extra })
    await bad.next('error')
  }
  bad.close()
  for (const count of [2, 4, 8]) {
    const opened = new Set<string>()
    const groups = []
    for (const format of [undefined, 'ctf', 'race']) {
      const first = await client()
      first.send({ type: 'queue', format, count })
      const room: Lobby = await first.next('lobby')
      assert.equal(room.format, format)
      assert.ok(!opened.has(room.code))
      opened.add(room.code)
      groups.push({ first, format, room })
    }
    for (const { first, format, room } of groups) {
      const others = await Promise.all(Array.from({ length: count - 1 }, client))
      for (const c of others) c.send({ type: 'queue', format, count })
      for (const c of [first, ...others]) {
        const msg = await c.next('start')
        assert.equal(msg.format, format)
        assert.equal(msg.code, room.code)
        const state: Frame = await c.next('state')
        assert.equal(state.objective?.kind, format)
      }
      for (const c of [first, ...others]) c.send({ type: 'leave' })
    }
    console.log(count, 'riders per queue, Elimination, CTF and race stayed separate')
  }
}
async function match(format: 'ctf' | 'race') {
  const a = await client(),
    b = await client()
  a.send({ type: 'create', format, count: 8 })
  const room = await a.next('lobby')
  b.send({ type: 'join', code: room.code })
  assert.equal((await b.next('lobby')).format, format)
  a.send({ type: 'fill' })
  await b.next('lobby', (m) => m.fill)
  for (const c of [a, b]) c.send({ type: 'ready' })
  const st = await b.next('start')
  await a.next('start')
  a.send({ type: 'key', keys: 1 })
  b.send({ type: 'key', keys: 1 })
  const test = (m: Frame) => m.tick > 570 && m.status === 'race'
  const first: Frame = await b.next('state', test, 22000)
  assert.deepEqual(first, await a.next('state', (m) => m.tick === first.tick))
  b.close()
  await a.next('state', (m) => m.bikes[1].bot)
  const back = await client()
  back.send({ type: 'resume', ticket: st.ticket, code: room.code })
  assert.equal((await back.next('start')).format, format)
  const restored: Frame = await back.next('state')
  assert.ok(restored.full && restored.objective?.kind === format && !restored.bikes[1].bot)
  console.log(format, 'private game, bot fill, sync and rejoin passed')
  const end: Frame = await a.next('state', (m) => m.status === 'over', 230000)
  assert.deepEqual(end, await back.next('state', (m) => m.status === 'over'))
  assert.ok(format === 'race' ? end.score.includes(24) : end.score.includes(3) || end.tick === 10800)
  for (const c of [a, back]) c.send({ type: 'ready' })
  for (const c of [a, back]) {
    assert.equal((await c.next('start')).format, format)
    assert.deepEqual((await c.next('state', (m) => m.status === 'ready')).score, [0, 0])
    c.send({ type: 'leave' })
  }
  console.log(format, 'match and rematch verified', end.tick / 60, end.score)
}
try {
  await Promise.all([queue(), match('ctf'), match('race')])
} finally {
  for (const ws of sockets) ws.close()
}
