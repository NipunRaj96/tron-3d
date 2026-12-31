export const MAX_BYTES = 1200

// Both clients use locally bundled scripts and fonts. The game sets colours,
// positions and progress indicators with inline CSS as the simulation runs.
export const securityHeaders = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
}

// Non-browser clients can omit these headers. Seat authorization is separate.
export function sameOrigin(expected: string, origin?: string | null, site?: string | null) {
  return (origin == null || origin === expected) && (site == null || site === 'same-origin')
}

// Where the browser may open rooms: its own address, plus the game server's
// when the site is hosted apart from it.
export function pagePolicy(server: string) {
  return (
    securityHeaders['content-security-policy'] +
    "; frame-ancestors 'none'; connect-src 'self' " +
    server +
    ' ' +
    server.replace(/^http/, 'ws')
  )
}

const lobbyActions = new Set(['ready', 'name', 'fill', 'side'])
const commands = new Set(['create', 'queue', 'join', 'resume', 'leave', ...lobbyActions])
const counter = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

// Check the wire format before touching room state. Mode and map compatibility
// are checked separately when selecting a room.
export function validMessage(m: Record<string, unknown>, hosted: boolean) {
  if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.type !== 'string') return false
  if (!commands.has(m.type) && !(hosted ? m.type === 'poll' : m.type === 'ping' || m.type === 'key'))
    return false
  if (m.name !== undefined && typeof m.name !== 'string') return false
  if (m.threeLives !== undefined && typeof m.threeLives !== 'boolean') return false
  if (m.teams !== undefined && !counter(m.teams)) return false
  if (m.team !== undefined && (!counter(m.team) || m.team >= 8)) return false
  if (m.type === 'key' || m.keys !== undefined) if (!counter(m.keys) || m.keys > 63) return false
  if (m.boost !== undefined && !counter(m.boost)) return false
  if (m.gp !== undefined && !counter(m.gp)) return false
  if (m.type === 'poll' && (m.keys === undefined) !== (m.boost === undefined)) return false
  if (hosted && lobbyActions.has(m.type))
    if (typeof m.action !== 'string' || !m.action.length || m.action.length > 48) return false
  return true
}
