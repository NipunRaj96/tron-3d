import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { connect } from 'node:net'
import { once } from 'node:events'
import { WebSocket } from 'ws'

let server: ChildProcess, port: string
before(async () => {
  server = spawn(process.execPath, ['server.ts'], {
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', SITE_ORIGIN: 'https://site.example/' },
  })
  let log = ''
  for await (const chunk of server.stdout!) {
    log += chunk
    port = /port: (\d+)/.exec(log)?.[1] ?? ''
    if (port) break
  }
})
after(() => server.kill())
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function rider(first: object) {
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/play')
  const inbox: any[] = []
  ws.on('message', (data) => inbox.push(JSON.parse(data.toString())))
  await once(ws, 'open')
  ws.send(JSON.stringify(first))
  return {
    ws,
    send: (m: object) => ws.send(JSON.stringify(m)),
    async next(match: (m: any) => boolean) {
      for (let i = 0; i < 400; i++) {
        const at = inbox.findIndex(match)
        if (at >= 0) return inbox.splice(0, at + 1).at(-1)
        await pause(10)
      }
      assert.fail('no matching message')
    },
  }
}
const lobby = (m: any) => m.type === 'lobby'

test('A refused upgrade that resets early leaves the server running', async () => {
  for (let i = 0; i < 12; i++) {
    const socket = connect(Number(port), '127.0.0.1')
    socket.on('error', () => {})
    await once(socket, 'connect')
    socket.write(
      'GET /play HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n' +
        'Origin: http://elsewhere.example\r\nSec-WebSocket-Version: 13\r\n' +
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
      () => socket.resetAndDestroy(),
    )
    await pause(25)
  }
  assert.equal(server.exitCode, null)
  assert.ok((await fetch('http://127.0.0.1:' + port + '/missing')).status === 404)
})

test('Only the named static site may open rooms from another address', async () => {
  const visit = async (origin: string) => {
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/play', {
      origin,
      headers: { 'sec-fetch-site': 'cross-site' },
    })
    const opened = await new Promise((r) => ws.once('open', () => r(true)).once('error', () => r(false)))
    ws.terminate()
    return opened
  }
  assert.equal(await visit('https://site.example'), true)
  for (const other of ['https://site.example.evil.test', 'http://site.example', 'null'])
    assert.equal(await visit(other), false)
})

test('The old address sends players and invites to the static site', async () => {
  for (const path of ['/', '/?room=ABCDEF02', '/index.html']) {
    const reply = await fetch('http://127.0.0.1:' + port + path, { redirect: 'manual' })
    assert.equal(reply.status, 302)
    assert.equal(reply.headers.get('location'), 'https://site.example' + path.replace('index.html', ''))
  }
})

test('A host who drops while sharing the invite keeps the room and the seat', async () => {
  const host = await rider({ type: 'create', count: 2, threeLives: true, name: 'Host' })
  const { code, ticket } = await host.next(lobby)
  host.ws.terminate()
  await pause(60)
  const guest = await rider({ type: 'join', code, name: 'Guest' })
  const seated = await guest.next(lobby)
  assert.equal(seated.players.length, 2)
  // The connected rider can run the lobby. Nothing starts without the host.
  assert.equal(seated.host, seated.id)
  guest.send({ type: 'ready' })
  assert.ok((await guest.next((m) => lobby(m) && m.players[1].ready)).players[0].ready === false)
  const back = await rider({ type: 'resume', code, ticket })
  const again = await back.next(lobby)
  assert.deepEqual([again.id, again.host, again.players[0].name], [0, 0, 'Host'])
  // A copied tab cannot fight over the seat with the old ticket.
  const copy = await rider({ type: 'resume', code, ticket })
  assert.match((await copy.next((m) => m.type === 'error')).message, /no longer reserved/)
  copy.ws.close()
  back.send({ type: 'ready' })
  assert.equal((await back.next((m) => m.type === 'start')).id, 0)
  await guest.next((m) => m.type === 'start')
  back.send({ type: 'leave' })
  guest.send({ type: 'leave' })
})

test('Leaving a lobby on purpose frees the seat at once', async () => {
  const host = await rider({ type: 'create', count: 2 })
  const { code } = await host.next(lobby)
  host.send({ type: 'leave' })
  await pause(60)
  const late = await rider({ type: 'join', code })
  assert.match((await late.next((m) => m.type === 'error')).message, /unavailable/)
  late.ws.close()
})

test('Adding bots once everyone is ready starts the match', async () => {
  const host = await rider({ type: 'create', count: 4, format: 'blade' })
  await host.next(lobby)
  host.send({ type: 'fill' })
  assert.equal((await host.next((m) => lobby(m) && m.fill)).players[0].ready, false)
  host.send({ type: 'fill' })
  host.send({ type: 'ready' })
  await host.next((m) => lobby(m) && !m.fill && m.players[0].ready)
  host.send({ type: 'fill' })
  assert.equal((await host.next((m) => m.type === 'start')).count, 4)
  host.send({ type: 'leave' })
})
