import { WebSocket } from 'ws'
import { once } from 'node:events'
import { strict as assert } from 'node:assert'
import type { Frame, Lobby } from '../src/network.ts'
const url = process.env.WS_URL || 'ws://localhost:3000/play'
async function check(count: number, queue: boolean, threeLives = false) {
  const sockets: WebSocket[] = []
  const results: string[][] = []
  let code = '',
    starts = 0
  const until = async (ok: () => boolean) => {
    const end = Date.now() + 50000
    while (!ok()) {
      if (Date.now() > end) throw Error('Room timed out ' + code)
      await new Promise((r) => setTimeout(r, 30))
    }
  }
  try {
    for (let i = 0; i < count; i++) {
      const ws = new WebSocket(url)
      sockets.push(ws)
      results.push([])
      ws.on('message', (data) => {
        const m = JSON.parse(data.toString()) as Lobby | Frame | { type: 'start'; id: number }
        if (m.type === 'lobby') {
          code = m.code
          assert.equal(m.threeLives, threeLives)
        }
        if (m.type === 'start') {
          starts++
          ws.send(JSON.stringify({ type: 'key', keys: m.id % 2 === 0 ? 5 : 1 }))
        }
        if (m.type === 'state' && ((m.status === 'end' && m.timer === 138) || m.status === 'over')) {
          results[i].push(JSON.stringify([m.status, m.winner, m.score, m.bikes.map((b) => [b.alive, b.lives])]))
        }
      })
      await once(ws, 'open')
      ws.send(JSON.stringify({ type: queue ? 'queue' : i ? 'join' : 'create', code, count, threeLives }))
      await until(() => !!code)
      if (!queue) ws.send(JSON.stringify({ type: 'ready' }))
    }
    await until(() => starts === count)
    await until(() => results.every((s) => s.at(-1)?.includes('over') === true))
    for (const r of results) assert.deepEqual(r, results[0])
    console.log(count + ' riders', queue ? 'queue' : 'private', 'agree on', results[0].at(-1))
    for (const s of sockets) s.send(JSON.stringify({ type: 'ready' }))
    await until(() => starts === count * 2)
    console.log('rematch', count, 'ok')
  } finally {
    sockets.forEach((ws) => ws.close())
  }
}
await Promise.all([
  check(2, false),
  check(4, true),
  check(8, false),
  check(2, true, true),
  check(4, false, true),
  check(8, true, true),
])
