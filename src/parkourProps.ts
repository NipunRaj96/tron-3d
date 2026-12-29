import * as T from 'three'
import { checkpoints } from './death.ts'
import {
  parkourBounds,
  parkourGap,
  parkourJumps,
  parkourLevel,
  parkourObstacles,
  type ParkourId,
} from './parkour.ts'

// Cloud tops and lava share one flat level, so the sky shader can draw them
// without a mesh and every tower can stand on it.
export const SEA = -52
const TRACK = 92

// Paint codes read by the architecture shader.
const STEEL = 0,
  GLOW = 1,
  HAZARD = 2,
  RUN = 3,
  MOLTEN = 4,
  RIGHT = 5,
  LEFT = 6

export const seeded = (seed: number) => () =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

// R and G hold soft tiling noise, B the distance to the nearest crack between
// cells, A fine grain. One small texture replaces all noise loops in shaders.
let shared: T.DataTexture | undefined
export function noise() {
  if (shared) return shared
  const N = 256,
    random = seeded(77)
  const data = new Uint8Array(N * N * 4)
  const fade = (t: number) => t * t * (3 - 2 * t)
  for (const channel of [0, 1]) {
    const sum = new Float32Array(N * N)
    for (let cells = 4, gain = 0.5; cells <= 64; cells *= 2, gain *= 0.52) {
      const grid = Array.from({ length: cells * cells }, random)
      const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)]
      for (let i = 0; i < N * N; i++) {
        const u = ((i % N) * cells) / N,
          v = (Math.floor(i / N) * cells) / N
        const x = Math.floor(u),
          y = Math.floor(v),
          a = fade(u - x),
          b = fade(v - y)
        sum[i] +=
          gain *
          ((at(x, y) * (1 - a) + at(x + 1, y) * a) * (1 - b) +
            (at(x, y + 1) * (1 - a) + at(x + 1, y + 1) * a) * b)
      }
    }
    // Stretch the contrast. A plain sum of octaves bunches up around the middle.
    for (let i = 0; i < N * N; i++) data[i * 4 + channel] = 255 * T.MathUtils.clamp(sum[i] * 1.9 - 0.45, 0, 1)
  }
  const C = 8,
    px = Array.from({ length: C * C }, random),
    py = Array.from({ length: C * C }, random)
  for (let i = 0; i < N * N; i++) {
    const u = ((i % N) * C) / N,
      v = (Math.floor(i / N) * C) / N
    let near = 9,
      next = 9
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = Math.floor(u) + dx,
          y = Math.floor(v) + dy
        const k = ((y + C) % C) * C + ((x + C) % C)
        const d = Math.sqrt((x + px[k] - u) ** 2 + (y + py[k] - v) ** 2)
        if (d < near) {
          next = near
          near = d
        } else if (d < next) next = d
      }
    data[i * 4 + 2] = 255 * Math.min(1, (next - near) * 1.6)
    data[i * 4 + 3] = random() * 256
  }
  shared = new T.DataTexture(data, N, N)
  shared.wrapS = shared.wrapT = T.RepeatWrapping
  shared.magFilter = T.LinearFilter
  shared.minFilter = T.LinearMipmapLinearFilter
  shared.generateMipmaps = shared.needsUpdate = true
  return shared
}

export const centerAt = (x: number, id: ParkourId) =>
  (parkourBounds(x, -1, id)[1] + parkourBounds(x, 1, id)[0]) / 2
const forkAt = (x: number, id: ParkourId) => parkourBounds(x, 1, id)[0] - parkourBounds(x, -1, id)[1]

// All static architecture in one mesh: gates, rings, cables, posts and signs.
export function architecture(id: ParkourId) {
  const magma = id === 'magma'
  const steel = magma ? new T.Color(0.17, 0.115, 0.14) : new T.Color(0.13, 0.19, 0.31),
    dark = magma ? new T.Color(0.085, 0.055, 0.075) : new T.Color(0.06, 0.09, 0.165),
    light = magma ? new T.Color(1, 0.42, 0.1) : new T.Color(0.12, 0.88, 1),
    second = magma ? new T.Color(1, 0.76, 0.24) : new T.Color(0.7, 0.45, 1),
    white = magma ? new T.Color(1, 0.9, 0.68) : new T.Color(0.85, 0.98, 1),
    amber = new T.Color(1, 0.67, 0.08),
    mint = new T.Color(0.26, 1, 0.66),
    red = new T.Color(1, 0.16, 0.12)

  const pos: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    paint: number[] = [],
    index: number[] = []
  const box = new T.BoxGeometry(),
    shape = box.attributes
  const v = new T.Vector3(),
    turn = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0),
    from = new T.Vector3(),
    to = new T.Vector3()
  function part(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: T.Color,
    mode = STEEL,
  ) {
    const first = pos.length / 3
    for (let i = 0; i < shape.position.count; i++) {
      v.fromBufferAttribute(shape.position, i)
        .set(v.x * w, v.y * h, v.z * d)
        .applyQuaternion(turn)
      pos.push(x + v.x, y + v.y, z + v.z)
      v.fromBufferAttribute(shape.normal, i).applyQuaternion(turn)
      normal.push(v.x, v.y, v.z)
      uv.push(shape.uv.getX(i), shape.uv.getY(i))
      paint.push(color.r, color.g, color.b, mode)
    }
    for (const i of box.index!.array) index.push(first + i)
  }
  type Point = [number, number, number]
  // A straight bar between two points. W is its width along the road.
  function bar(a: Point, b: Point, w: number, d: number, color: T.Color, mode = STEEL) {
    from.set(...a)
    to.set(...b)
    const length = from.distanceTo(to)
    const mid = from.clone().add(to).multiplyScalar(0.5)
    turn.setFromUnitVectors(up, to.sub(from).divideScalar(length))
    part(mid.x, mid.y, mid.z, w, length, d, color, mode)
    turn.identity()
  }

  // The frame that spans a deck. Skyrail rides through rings, Magma Run
  // through braced furnace frames. Offsets are in the plane across the road.
  function frame(x: number, z: number, y: number, half: number, color: T.Color, heavy = 1) {
    const points: [number, number][] = magma
      ? [
          [-1, -8],
          [-1, 9],
          [-0.7, 17],
          [0.7, 17],
          [1, 9],
          [1, -8],
        ].map(([a, b]) => [a * half, b * (0.45 + half / 46)])
      : Array.from({ length: 33 }, (_, i) => {
          const a = (i / 32) * Math.PI * 2 + Math.PI / 32
          return [half * 1.05 * Math.cos(a), 3 + half * 0.84 * Math.sin(a)]
        })
    const w = 1.7 * heavy,
      d = 1.5 * heavy
    for (let i = 1; i < points.length; i++) {
      const [z0, y0] = points[i - 1],
        [z1, y1] = points[i]
      bar([x, y + y0, z + z0], [x, y + y1, z + z1], w, d, steel)
      // The lit strip sits on the face that riders approach, towards the road.
      const k = 1 - 0.55 / half
      bar(
        [x - w / 2, y + y0 * k, z + z0 * k],
        [x - w / 2, y + y1 * k, z + z1 * k],
        0.22,
        0.42 * heavy,
        color,
        GLOW,
      )
    }
    if (magma)
      for (const s of [-1, 1]) {
        const top = 17 * (0.45 + half / 46)
        bar([x, y + top * 0.32, z + s * half], [x + 7, y - 3, z + s * (half + 1)], 0.8, 0.8, dark)
        part(x - w / 2, y + top - 1.1, z + s * half * 0.42, 0.2, 0.5, half * 0.32, white, GLOW)
      }
  }
  // Frame both decks where the road is split and the whole road where it is not.
  function frames(x: number, color?: T.Color, heavy = 1) {
    const fork = forkAt(x, id)
    if (fork > 0 && fork < 9) return
    if (fork) {
      for (const s of [-1, 1]) {
        const [lo, hi] = parkourBounds(x, s, id),
          z = (lo + hi) / 2
        frame(x, z, parkourLevel(x, z, id), (hi - lo) / 2 + 2, color ?? (s < 0 ? light : second), heavy)
      }
    } else {
      const lo = parkourBounds(x, -1, id)[0],
        hi = parkourBounds(x, 1, id)[1],
        z = (lo + hi) / 2
      frame(x, z, parkourLevel(x, z, id), (hi - lo) / 2 + 2, color ?? light, heavy)
    }
  }

  const jumps = parkourJumps(id),
    obstacles = parkourObstacles(id)
  const busy = (x: number, room: number) =>
    checkpoints.some((c) => Math.abs(c - x) < room) ||
    obstacles.some((p) => Math.abs(p.x - x) < room + p.r) ||
    jumps.some(([lip, land]) => x > lip - room && x < land + room)

  for (const x of checkpoints) {
    const finish = x === 1600
    frames(x, finish ? white : mint, 1.35)
    if (finish) frames(x + 7, white, 1.35)
    const lo = parkourBounds(x, -1, id)[0],
      hi = parkourBounds(x, 1, id)[1]
    if (!finish) part(x, parkourLevel(x, lo, id) + 0.03, (lo + hi) / 2, 0.7, 0.08, hi - lo - 1.6, mint, GLOW)
  }
  // Sets of frames set the rhythm. The gaps between sets keep the view open.
  for (let x = 22; x < 1590; x += 33) if (x % 264 < 150 && !busy(x, 13)) frames(x)
  for (let x = 1512; x < 1600; x += 12) if (!busy(x, 5)) frames(x, second)

  for (const [lip, land] of jumps) {
    const lo = parkourBounds(lip, -1, id)[0],
      hi = parkourBounds(lip, 1, id)[1],
      z = (lo + hi) / 2,
      wide = hi - lo
    frame(lip - 1, z, 5, wide / 2 + 2.6, amber, 1.8)
    frame((lip + land) / 2, z, 6, wide / 2 + 4, white, 0.8)
    frame(land + 1, z, 0, wide / 2 + 2.6, mint, 1.8)
    // Both broken road ends show a bright lip above a hazard face.
    part(lip - 0.2, 4.95, z, 0.7, 0.34, wide, white, GLOW)
    part(lip + 0.1, 3.1, z, 0.5, 3.4, wide, amber, HAZARD)
    part(land, -0.12, z, 0.9, 0.34, wide, mint, GLOW)
    part(land - 0.1, -2.3, z, 0.6, 4, wide, amber, HAZARD)
    part(land - 0.3, -4.7, z, 0.8, 0.6, wide, red, GLOW)
    for (const s of [-1, 1])
      for (let i = 0; i < 5; i++) {
        // Lights climb towards the lip to pull the eye up the ramp.
        const at = lip - 30 + i * 7
        const y = parkourLevel(at, 0, id)
        part(at, y + 1.6 + i * 0.7, z + s * (wide / 2 + 1), 1.2, 3.4 + i * 1.4, 0.9, dark)
        part(at - 0.66, y + 1.8 + i * 0.7, z + s * (wide / 2 + 0.9), 0.14, 2.6 + i * 1.4, 0.55, amber, GLOW)
      }
    if (magma) {
      // Molten curtains pour out of the broken road and light the chasm.
      for (const s of [-1, 0, 1])
        part(land + 0.4, -29, z + s * wide * 0.31, 1.2, 47, wide * 0.17, light, MOLTEN)
    } else for (const s of [-1, 1]) part(land + 0.6, -26, z + s * wide * 0.36, 1.4, 44, 1.4, light, RUN)
  }

  // Posts, a service pipe and the deck supports.
  for (let x = -24; x <= 1650; x += 24)
    for (const s of [-1, 1]) {
      const edge = (u: number) => parkourBounds(u, s, id)[s < 0 ? 0 : 1]
      const z = edge(x) + s * 1.1,
        y = parkourLevel(x, z, id)
      const color = forkAt(x, id) > 0 && s > 0 ? second : light
      if (!parkourGap(x, 0, id)) {
        part(x, y + 0.6, z, 1, 6, 0.9, steel)
        part(x - 0.52, y + 1.7, z - s * 0.1, 0.12, 3.2, 0.5, color, GLOW)
        part(x, y + 3.75, z - s * 0.9, 1.3, 0.3, 2.6, dark)
        part(x, y + 3.56, z - s * 1.1, 1, 0.12, 2, white, GLOW)
      }
      if (parkourGap(x, 0, id) || parkourGap(x + 24, 0, id) || parkourGap(x + 12, 0, id)) continue
      const z1 = edge(x + 24) + s * 1.1
      bar(
        [x, y - 1.5, z + s * 0.9],
        [x + 24, parkourLevel(x + 24, z1, id) - 1.5, z1 + s * 0.9],
        1,
        1,
        color,
        RUN,
      )
      if (x % 48 === 0) {
        const c = parkourBounds(x, s, id)
        const mid = (c[0] + c[1]) / 2,
          h = parkourLevel(x, mid, id)
        part(x, (h + SEA) / 2 - 1.5, mid, 5, h - SEA - 3, 6, dark)
        bar([x, h - 14, mid], [x, h - 2, z - s * 2], 2.4, 2, steel)
        bar([x, h - 14, mid], [x, h - 2, mid - (z - s * 2 - mid)], 2.4, 2, steel)
        part(x - 2.55, (h + SEA) / 2, mid, 0.14, h - SEA - 12, 0.6, color, RUN)
      }
    }

  // Arrow boards stand on the outside of each bend, where a late rider drifts.
  for (let x = 292; x < 1350; x += 14) {
    const slope = (centerAt(x + 18, id) - centerAt(x + 4, id)) / 14
    if (Math.abs(slope) < 0.14 || parkourGap(x, 0, id) || (x > 640 && x < 770)) continue
    const s = slope > 0 ? -1 : 1
    const z = parkourBounds(x, s, id)[s < 0 ? 0 : 1] + s * 1.9
    const y = parkourLevel(x, z, id)
    part(x + 0.3, y + 3, z, 0.3, 3.5, 7.1, dark)
    part(x, y + 3, z, 0.3, 3, 6.6, amber, slope > 0 ? RIGHT : LEFT)
  }

  // A second line runs beside the course and carries the moving trains.
  for (const s of [-1, 1]) {
    part(880, 11.2, s * TRACK, 2700, 1.6, 4.4, dark)
    part(880, 11.5, s * (TRACK - 2.3), 2700, 0.35, 0.2, light, RUN)
    for (let x = -300; x < 2100; x += 75) part(x, (10 + SEA) / 2, s * TRACK, 3.4, 10 - SEA, 3, dark)
  }

  if (magma) {
    // Crushers hang from bridges with twin rails, so their path is clear.
    for (const p of obstacles) {
      if (forkAt(p.x, id) > 0) continue
      const lo = parkourBounds(p.x, -1, id)[0] - 4,
        hi = parkourBounds(p.x, 1, id)[1] + 4,
        z = (lo + hi) / 2,
        y = parkourLevel(p.x, p.z, id)
      for (const e of [-1, 1]) {
        const x = p.x + e * p.r * 0.62
        part(x, y + 24.6, z, 1.6, 2.2, hi - lo + 4, steel)
        part(x + e * 0.9, y + 23.8, z, 0.2, 0.4, hi - lo, red, GLOW)
        for (const s of [-1, 1]) {
          const edge = s < 0 ? lo : hi
          part(x, y + 7, edge, 2.2, 36, 2.6, steel)
          part(x - 1.2, y + 7, edge - s * 0.4, 0.2, 26, 0.5, red, GLOW)
        }
      }
      for (const s of [-1, 1]) {
        const edge = s < 0 ? lo : hi
        part(p.x, y + 26.8, edge, p.r * 1.6, 2.4, 4, dark)
        part(p.x - p.r * 0.62 - 1.3, y + 2.4, edge - s * 0.1, 0.2, 4.4, 2.8, amber, HAZARD)
      }
    }
    // Foundry blocks with a furnace mouth and a long fall of molten metal.
    const random = seeded(311)
    for (let i = 0; i < 26; i++) {
      const s = i % 2 ? 1 : -1,
        x = 70 + i * 62 + random() * 24
      const d = 18 + random() * 14,
        w = 22 + random() * 16
      let z = Math.abs(parkourBounds(x, s, id)[s < 0 ? 0 : 1]) + 24 + d / 2 + random() * 10
      if (z + d / 2 > TRACK - 6) z = TRACK + 8 + d / 2
      const top = 13 + random() * 26
      const front = x - w / 2
      part(x, (top + SEA) / 2, s * z, w, top - SEA, d, dark)
      part(x, top + 2, s * z, w * 0.7, 4, d * 0.72, steel)
      part(x, top - 3, s * z, w + 1, 1, d + 1, light, GLOW)
      for (const e of [-1, 1]) {
        part(front - 0.8, (top + SEA) / 2, s * z + e * d * 0.4, 1.6, top - SEA + 2, 2.2, steel)
        part(x + e * w * 0.24, top + 15, s * z, 4.6, 28, 4.6, steel)
        part(x + e * w * 0.24, top + 28, s * z, 5, 1, 5, light, GLOW)
      }
      part(front - 1.5, top - 7, s * z, 5, 3.4, d * 0.5, steel)
      part(front - 2.4, (top - 6 + SEA) / 2, s * z, 1.8, top - 6 - SEA, d * 0.34, light, MOLTEN)
    }
  } else {
    // Cable-stayed pylons. The fans follow the deck edges through the bends.
    for (const x of [-30, 312, 850, 1010, 1222, 1402]) {
      const fork = forkAt(x, id) > 0
      for (const deck of fork ? [-1, 1] : [0]) {
        const ends = (u: number) =>
          deck ? parkourBounds(u, deck, id) : [parkourBounds(u, -1, id)[0], parkourBounds(u, 1, id)[1]]
        const [lo, hi] = ends(x),
          z = (lo + hi) / 2,
          y = parkourLevel(x, z, id)
        const color = deck > 0 ? second : light
        const top = y + 66
        for (const s of [-1, 1]) {
          const foot = s < 0 ? lo - 3 : hi + 3
          bar([x, SEA, foot], [x, y + 14, foot], 4.4, 3.2, steel)
          bar([x, y + 13, foot], [x, top, z + s * 2], 3.8, 2.8, steel)
          bar([x - 2, y + 2, foot - s * 0.6], [x - 2, y + 14, foot - s * 0.6], 0.2, 0.7, color, GLOW)
          bar([x - 2, y + 14, foot - s * 0.6], [x - 2, top, z + s * 1.4], 0.2, 0.7, color, GLOW)
          for (let i = 1; i <= 5; i++)
            for (const e of [-1, 1]) {
              const u = x + e * i * 18
              const anchor = ends(u)[s < 0 ? 0 : 1] + s * 1.5
              if (u < -34 || parkourGap(u, 0, id)) continue
              bar(
                [x, top - 2 - i * 2, z + s * 1.6],
                [u, parkourLevel(u, anchor, id), anchor],
                0.26,
                0.26,
                color,
                RUN,
              )
            }
        }
        part(x, y + 40, z, 3, 2.4, 14, steel)
        part(x, top + 9, z, 1, 20, 1, steel)
        part(x, top + 19.5, z, 1.7, 1.7, 1.7, red, GLOW)
      }
    }
  }

  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('paint', new T.Float32BufferAttribute(paint, 4))
  geometry.setIndex(index)
  return geometry
}

// Towers for Skyrail, basalt and chimneys for Magma Run. The instance colour
// carries taper, kind and a random key, not a colour.
export function horizonProps(id: ParkourId, material: T.Material) {
  const magma = id === 'magma'
  const mesh = new T.InstancedMesh(
    magma
      ? new T.CylinderGeometry(0.5, 0.5, 1, 6, 1).translate(0, 0.5, 0)
      : new T.BoxGeometry().translate(0, 0.5, 0),
    material,
    1500,
  )
  const m = new T.Matrix4(),
    data = new T.Color(),
    random = seeded(magma ? 981 : 249)
  let count = 0
  function add(x: number, y: number, z: number, w: number, h: number, d: number, taper: number, kind = 0) {
    mesh.setMatrixAt(count, m.makeScale(w, h, d).setPosition(x, y, z))
    mesh.setColorAt(count++, data.setRGB(taper, kind, random()))
  }
  for (const s of [-1, 1])
    for (let row = 0; row < 3; row++)
      for (let x = -260; x < 2100; x += (magma ? 40 : 34) + row * 14 + random() * 28) {
        const near = Math.max(
          ...[-30, 0, 30].map((dx) => Math.abs(parkourBounds(x + dx, s, id)[s < 0 ? 0 : 1])),
        )
        const w = 15 + random() * 20 + row * 5
        let z = near + 42 + row * 82 + random() * 48
        // Leave the train line clear.
        if (Math.abs(z - TRACK) < w / 2 + 7) z = TRACK + 7 + w / 2
        z *= s
        if (magma) {
          if (random() < 0.2 + row * 0.08) {
            // Chimney, collar and furnace-lit crown.
            const h = 80 + random() * 78 + row * 22
            add(x, SEA, z, w * 0.62, h, w * 0.62, 0.52, 1)
            add(x, SEA + h, z, w * 0.4, 3, w * 0.4, 1.1, 1)
            add(x, SEA, z, w * 1.15, 40 + random() * 22, w * 1.15, 0.9, 0)
          } else {
            // Columns of one outcrop step down away from its tallest stack.
            const peak = 42 + row * 22 + random() ** 2 * 74
            for (let i = 0; i < 6; i++) {
              const a = i * 1.05 + random() * 0.4,
                r = i ? w * (0.5 + random() * 0.24) : 0
              add(
                x + r * Math.cos(a),
                SEA,
                z + r * Math.sin(a),
                w * 0.62,
                peak * (i ? 0.45 + random() * 0.42 : 1),
                w * 0.62,
                0.94,
              )
            }
          }
          continue
        }
        const h = 48 + row * 26 + random() ** 2 * 118,
          d = w * (0.72 + random() * 0.4)
        const spire = random()
        if (spire > 0.76) {
          // Needle towers taper all the way to a mast.
          add(x, SEA, z, w * 0.9, h * 1.35, d * 0.9, 0.22)
          add(x, SEA + h * 1.35, z, 0.9, 26, 0.9, 0.4, 1)
        } else {
          add(x, SEA, z, w, h, d, 0.94)
          add(x, SEA + h, z, w * 0.72, 9 + random() * 22, d * 0.72, 0.8)
          if (spire > 0.3) add(x, SEA + h + 9, z, 0.8, 26 + random() * 22, 0.8, 0.5, 1)
        }
      }
  // Low roofs under the forks and gaps give the drop a sense of depth.
  for (let i = 0; i < 110; i++) {
    const x = 10 + random() * 1690,
      z = centerAt(x, id) + random() * 130 - 65
    const w = 9 + random() * 13
    add(x, SEA, z, w, 9 + random() * 21, w, 0.9)
  }
  mesh.count = count
  return mesh
}

// Trains on the outer lines, then small craft between the towers. The shader
// moves them, so the matrices never change.
export function traffic(id: ParkourId, material: T.Material) {
  const craft = id === 'magma' ? 12 : 60
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), material, 10 + craft)
  const m = new T.Matrix4(),
    data = new T.Color(),
    random = seeded(63)
  for (let i = 0; i < 10 + craft; i++) {
    const s = i % 2 ? 1 : -1
    if (i < 10) m.makeScale(86, 4.4, 3.8).setPosition(Math.floor(i / 2) * 480, 14.3, s * TRACK)
    else
      m.makeScale(5 + random() * 9, 0.5, 0.9).setPosition(
        random() * 2400,
        -14 + random() * 92,
        s * (104 + random() * 180),
      )
    mesh.setMatrixAt(i, m)
    mesh.setColorAt(i, data.setRGB(s * (i < 10 ? 78 : 26 + random() * 46), i < 10 ? 1 : 0, random()))
  }
  mesh.frustumCulled = false
  return mesh
}

// Turned from one profile so a hazard costs a single instance. Radii are
// fractions of the collision radius. Heights are metres above the deck.
export function hazardShape(id: ParkourId) {
  const profile: [number, number][] =
    id === 'magma'
      ? [
          [0.9, 0.12],
          [1, 0.2],
          [1, 1],
          [0.92, 1.05],
          [0.92, 1.5],
          [1, 1.55],
          [1, 4.4],
          [0.9, 4.6],
          [0.88, 7.4],
          [1, 7.6],
          [1, 8.6],
          [0.66, 10],
          [0.36, 10.4],
          [0.36, 23],
          [0.85, 23.2],
          [0.85, 27],
          [0, 27.4],
        ]
      : [
          [1, -0.5],
          [1, 0.9],
          [0.94, 1],
          [0.94, 1.5],
          [1, 1.6],
          [1, 4.4],
          [0.8, 4.8],
          [0.66, 9],
          [0.7, 9.2],
          [0.7, 10],
          [0.44, 10.4],
          [0.22, 24],
          [0.3, 24.3],
          [0.3, 25],
          [0.02, 46],
        ]
  return new T.LatheGeometry(
    profile.map(([r, y]) => new T.Vector2(r, y)),
    28,
  )
}
