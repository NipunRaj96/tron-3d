import { WebSocket } from 'ws'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { Game } from '../src/sim.ts'
import { receive } from '../src/network.ts'
const url = process.env.WS_URL || 'ws://localhost:3000/play'
const clients: WebSocket[] = []
async function client() {
  const ws = new WebSocket(url)
  clients.push(ws)
  const messages: any[] = []
  ws.on('message', (data) => messages.push(JSON.parse(data.toString())))
  await once(ws, 'open')
  return {
    send(m: object) {
      ws.send(JSON.stringify(m))
    },
    close() {
      ws.close()
    },
    async next(type: string, filter = (v: any) => true) {
      const deadline = Date.now() + 8500
      while (Date.now() < deadline) {
        const match = messages.findIndex((m) => m.type === type && filter(m))
        if (match !== -1) return messages.splice(match, 1)[0]
        await new Promise((r) => setTimeout(r, 10))
      }
      throw Error('No message ' + type)
    },
  }
}
try {
  const host = await client(),
    guest = await client()
  host.send({ type: 'create', count: 4, threeLives: true })
  const { code } = await host.next('lobby')
  guest.send({ type: 'join', code })
  await guest.next('lobby')
  guest.send({ type: 'fill' })
  host.send({ type: 'fill' })
  const lobby = await guest.next('lobby', (m) => m.fill)
  assert.equal(lobby.host, 0)
  for (const c of [guest, host]) c.send({ type: 'ready' })
  const st = await host.next('start')
  await guest.next('start')
  // Parked bikes draw no trail.
  for (const c of [guest, host]) c.send({ type: 'key', keys: 1 })
  const first = await guest.next('state', (m) => m.tick > 60)
  assert.deepEqual(
    first.bikes.map((b: any) => b.bot),
    [false, false, true, true],
  )
  host.close()
  const lost = await guest.next('state', (m) => m.bikes[0].bot)
  const rejected = await client()
  rejected.send({ type: 'resume', code, ticket: '' })
  await rejected.next('error')
  const restored = await client()
  restored.send({ type: 'resume', code, ticket: st.ticket })
  const fresh = await restored.next('start')
  assert.equal(fresh.id, st.id)
  assert.notEqual(fresh.ticket, st.ticket)
  const state = await restored.next('state')
  assert.ok(state.full && state.tick >= lost.tick && !state.bikes[0].bot)
  const g = new Game(4, false, true)
  receive(g, state)
  assert.ok(g.bikes.every((b) => b.trail.length >= 20))
  const next = await restored.next('state')
  receive(g, next)
  for (const b of g.bikes) assert.equal(b.trail.length, new Set(b.trail.map((p) => p.t)).size)
  const consistent = await guest.next('state', (m) => m.tick === next.tick)
  assert.deepEqual(consistent, next)
  rejected.send({ type: 'resume', code, ticket: st.ticket })
  await rejected.next('error')
  restored.send({ type: 'leave' })
  await guest.next('state', (m) => m.tick > next.tick && m.bikes[0].bot)
  guest.send({ type: 'leave' })
  console.log(
    'Host fill, stand-in, seat recovery, ticket rotation, trail history, synchronized clients and voluntary exit passed',
  )
} finally {
  for (const c of clients) c.close()
}
