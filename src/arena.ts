import type { Bike } from './sim.ts'
import type { MapId } from './maps.ts'

// Heights are world elevations, including the sunken deck. For both layouts,
// the outermost solid ends inside r=96, clear of starts, flags and respawns.
export type Post = { x: number; z: number; r: number; h: number }
type Pad = { x: number; z: number; r: number }
type Arena = { posts: Post[]; pads: Pad[] }

function pair(x: number, z: number, r: number, h: number) {
  return [
    { x, z, r, h },
    { x: -x, z: -z, r, h },
  ]
}
const pads = [-28, 28].map((x) => ({ x, z: 0, r: 8 }))
const foundry: Arena = {
  pads,
  // Twin tall stacks frame a 22 m passage. Cut across the apron on
  // either side to approach the next gap from behind the furnaces.
  posts: [...pair(0, 22, 11, 33), ...pair(61, 36, 10, 14), ...pair(61, -36, 10, 14), ...pair(0, 84, 11, 21)],
}
const rift: Arena = {
  pads,
  // A 3.2 m high sill joins the needles. Two offset chicanes lead
  // around it. Half-turn symmetry gives each base the same choices.
  posts: [
    ...pair(0, 27, 8, 48),
    ...pair(60, -26, 8, 26),
    ...pair(66, 46, 8, 16),
    ...pair(46, -68, 9, 34),
    ...pair(0, 12, 7, -10.8),
    { x: 0, z: 0, r: 7, h: -10.8 },
  ],
}
const empty: Arena = { posts: [], pads: [] }
export function arenaFor(mapId: MapId): Arena {
  return mapId === 'foundry' ? foundry : mapId === 'rift' ? rift : empty
}

export function strikesPost(b: Bike, mapId: MapId) {
  for (const p of arenaFor(mapId).posts) {
    if (b.p.y > p.h) continue
    if ((p.x - b.p.x) ** 2 + (p.z - b.p.z) ** 2 < (p.r + 0.55) ** 2) return true
  }
  return false
}

// A one-way impulse on the painted launch stripe. Crossing back over
// the second pad on landing cannot immediately start another jump.
export const padSpeed = 27
export const stripeX = 24
export function launchPad(b: Bike, mapId: MapId, speed: number) {
  if (speed < padSpeed || Math.abs(b.d.x) < 0.8) return
  for (const pad of arenaFor(mapId).pads) {
    const side = Math.sign(pad.x)
    if (b.old.x * side <= stripeX || b.p.x * side > stripeX) continue
    if ((b.p.x - pad.x) ** 2 + (b.p.z - pad.z) ** 2 > pad.r ** 2) continue
    b.v.copy(b.d).multiplyScalar(Math.max(32, speed))
    b.v.y = 24
    b.air = true
    return true
  }
}

// Apply the same five steering probes used for trails to solids. Test the
// entire path even for rookies since a bike needs room to turn at full speed.
export function postRisks(b: Bike, mapId: MapId, paths: { x: number; z: number }[][], risks: Float32Array) {
  const posts = arenaFor(mapId).posts
  if (!posts.length) return
  const angle = Math.atan2(b.d.z, b.d.x) - b.slip
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const speed = b.speed
  // Let an aligned rider commit to the shortcut instead of swerving
  // away from the low sill just before reaching its take-off stripe.
  const jumping =
    speed >= padSpeed &&
    Math.abs(c) > 0.98 &&
    b.p.x * c < 0 &&
    Math.abs(b.p.x) >= stripeX &&
    Math.abs(b.p.z - (b.p.x * s) / c) < 6 &&
    Math.abs(b.p.z) < 6
  for (const post of posts) {
    const dx = post.x - b.p.x,
      dz = post.z - b.p.z
    if (dx * dx + dz * dz > 52 * 52 || (jumping && post.h < 0)) continue
    const x = dx * c + dz * s,
      z = dz * c - dx * s
    const margin = (post.r + 3.8) ** 2
    for (let j = 0; j < paths.length; j++) {
      for (let k = 0; k < paths[j].length; k++) {
        const p = paths[j][k]
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < margin) {
          // Close to a post every arc touches it. Prefer the one that digs in least.
          let deep = margin
          for (const q of paths[j]) deep = Math.min(deep, (q.x - x) ** 2 + (q.z - z) ** 2)
          risks[j] = Math.max(risks[j], 62 / (k + 1) + 20 * (1 - deep / margin))
          break
        }
      }
    }
  }
}

// Point flag runners at the centre of a launch pad well before a crossing.
// Wider approaches take the nearest uninterrupted lane past the twin towers.
export function chooseCrossing(b: Bike, mapId: MapId, aim: Bike['p']) {
  if (mapId !== 'foundry' && mapId !== 'rift') return
  const { x, z } = b.p
  const remaining = Math.abs(x)
  if (remaining < 12 || remaining > 100 || x * (x + aim.x) >= 0) return
  // Decide early and stick to it. Near the stacks it is too late to change lanes.
  if (Math.abs(z) < (remaining > 40 ? 24 : 12) && (remaining >= stripeX || mapId === 'foundry')) {
    aim.set(-Math.sign(x) * Math.max(15, remaining - stripeX), 0, -z)
  } else if (remaining < 55 && Math.abs(z) < 55) {
    aim.set(-x, 0, (z < 0 ? -45 : 45) - z)
  }
}
