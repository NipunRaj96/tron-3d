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
  const isolated = await client()
  isolated.send({ type: 'queue', count: 4, threeLives: false })
  const normal: Lobby = await isolated.next('lobby')
  const list = await Promise.all(Array.from({ length: 4 }, client))
  for (const c of list) c.send({ type: 'queue', count: 4, teams: 4 })
  const starts = await Promise.all(list.map((c) => c.next('start')))
  assert.ok(starts.every((m) => m.code !== normal.code && m.teams === 4))
  assert.equal(new Set(starts.map((m) => m.code)).size, 1)
  isolated.send({ type: 'leave' })
  const frames: Frame[] = await Promise.all(list.map((c) => c.next('state', (f) => f.status === 'over', 32000)))
  for (const frame of frames) {
    assert.deepEqual(frame, frames[0])
    assert.equal(frame.winner, -1)
    assert.equal(frame.tick, 1200)
    assert.equal(frame.crashes.length, 4)
  }
  for (const c of list) c.send({ type: 'ready' })
  for (const c of list) assert.equal((await c.next('start')).teams, 4)
  for (const c of list) c.send({ type: 'leave' })
  console.log('Four-way Sumo queue isolated from normal matches. Simultaneous timeout and rematch passed.')
}
async function privateRoom() {
  const host = await client(),
    guest = await client()
  host.send({ type: 'create', count: 6, teams: 4 })
  await host.next('error')
  host.send({ type: 'create', count: 8, teams: 4, threeLives: true })
  const room: Lobby = await host.next('lobby')
  assert.equal(room.threeLives, false)
  guest.send({ type: 'join', code: room.code })
  await guest.next('lobby')
  guest.send({ type: 'side', team: 3 })
  await guest.next('lobby', (m) => m.id === 3)
  host.send({ type: 'fill' })
  await guest.next('lobby', (m) => m.fill)
  for (const c of [host, guest]) c.send({ type: 'ready' })
  const st = await guest.next('start')
  assert.equal(st.id, 3)
  const first: Frame = await host.next('state', (f) => f.tick > 0)
  assert.deepEqual(first.sumo, st.dome)
  assert.deepEqual(
    first.bikes.map((b) => b.team),
    [0, 1, 2, 3, 0, 1, 2, 3],
  )
  guest.close()
  await host.next('state', (f) => f.bikes[3].bot)
  const back = await client()
  back.send({ type: 'resume', code: room.code, ticket: st.ticket })
  const restored = await back.next('start')
  assert.equal(restored.id, 3)
  assert.deepEqual(restored.dome, st.dome)
  const next: Frame = await back.next('state', (f) => f.tick === 1200, 26500)
  assert.deepEqual(next, await host.next('state', (f) => f.tick === 1200))
  assert.equal(next.sumo?.index, 1)
  assert.equal(next.sumo?.radius, 32.5)
  assert.ok(!next.bikes[0].alive && !next.bikes[3].alive)
  for (const c of [back, host]) c.send({ type: 'leave' })
  console.log(
    'Four teams of two, side selection, bot fill, reconnect, authoritative deadline and next dome passed.',
  )
}
try {
  await Promise.all([queue(), privateRoom()])
} finally {
  for (const ws of sockets) ws.close()
}
