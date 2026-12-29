// The public edge deployment uses a same-origin HTTPS channel. Coalesce input
// changes to the latest steering state but retain short boost presses.
import type { Frame } from './network.ts'
export class HostedRoom {
  readyState = 0
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  private first: any
  private identity?: { code: string; ticket: string }
  private agenda: { type: string; team?: number; action: string }[] = []
  private keys = 0
  private boost = 0
  private state?: Frame
  private match = 0
  private lastLobby = ''
  private busy = false
  private timer = 0
  private sentBoost = 0
  private sent = -1
  private heartbeat = 0
  private stale = 0
  private left = false
  constructor() {
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.onopen?.()
    })
  }
  private emit(message: object) {
    if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(message) })
  }
  send(data: string) {
    if (this.readyState !== 1) return
    const m = JSON.parse(data)
    if (m.type === 'ping') return
    if (m.type === 'leave') {
      this.left = true
      if (this.identity)
        void fetch('/play', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'leave', ...this.identity }),
          keepalive: true,
        }).catch(() => {})
      return
    }
    if (m.type === 'key') {
      this.keys = m.keys & 31
      if (this.keys & 16) this.boost++
    } else if (!this.identity && !this.first) this.first = m
    else if (this.agenda.length < 8) this.agenda.push({ ...m, action: crypto.randomUUID() })
    if (!this.busy) this.schedule(0)
  }
  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    clearTimeout(this.timer)
    this.onclose?.()
  }
  private schedule(delay: number) {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.roundTrip(), delay)
  }
  private async roundTrip() {
    if (this.readyState !== 1 || this.left || this.busy) return
    this.busy = true
    const start = performance.now()
    const next = this.agenda[0]
    const input = this.keys,
      boost = this.boost
    const transmit = !next && (input !== this.sent || start - this.heartbeat > 900 || boost !== this.sentBoost)
    const body = this.first ?? {
      ...this.identity,
      ...(next ?? { type: 'poll' }),
      from: this.state?.tick,
      elapsed: this.state?.elapsed,
      match: this.match,
      ...(transmit ? { keys: input, boost } : {}),
    }
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 4300)
    let delay = 500
    try {
      const response = await fetch('/play', {
        method: 'POST',
        cache: 'no-store',
        signal: controller.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw Error('Network unavailable')
      const msg = await response.json()
      if (this.readyState !== 1 || this.left) return
      this.emit({ type: 'pong', sent: start })
      if (msg.type === 'retry') {
        delay = 90
        return
      }
      if (msg.type === 'error') {
        this.emit(msg)
        return
      }
      this.stale = 0
      const resumed = this.first?.type === 'resume'
      this.first = undefined
      if (next) this.agenda.shift()
      if (transmit && body.type === 'poll') {
        this.heartbeat = start
        this.sent = input
        this.sentBoost = boost
      }
      this.identity = { code: msg.code, ticket: msg.ticket }
      if (msg.type === 'lobby') {
        const s = JSON.stringify(msg)
        if (s !== this.lastLobby) {
          this.lastLobby = s
          this.state = undefined
          this.keys = this.boost = 0
          this.emit(msg)
        }
        delay = 550
      } else if (msg.type === 'match') {
        const { frame, ...info } = msg
        if (this.match !== msg.match || resumed) {
          this.lastLobby = ''
          this.match = msg.match
          this.keys = this.boost = 0
          this.sent = -1
          this.emit({ ...info, type: 'start', dome: frame.sumo })
        }
        this.state = frame
        this.emit(frame)
        delay = frame.status === 'over' ? 650 : Math.max(0, 55 - (performance.now() - start))
      }
      if (this.agenda.length || this.keys !== input || this.boost !== boost) delay = 0
    } catch {
      if (++this.stale >= 3 || !this.identity) {
        this.close()
        return
      }
      delay = 250 * this.stale
    } finally {
      clearTimeout(timeout)
      this.busy = false
      if (this.readyState === 1 && !this.left) this.schedule(delay)
    }
  }
}
