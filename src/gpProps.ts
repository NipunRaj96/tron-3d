import * as T from 'three'
import { HALF, WALL, type Track } from './gp.ts'

// Everything solid beside a Tron:GP circuit: gantry, boards, stands, pits,
// bridges and the flora or towers of each land. One merged mesh, one instanced.
export type V3 = [number, number, number]
// Plain, glowing, lettering, crowd, start lamp.
const SOLID = 0,
  GLOW = 1,
  TEXT = 2,
  CROWD = 3,
  LAMP = 4
const words = ['TRON:GP', 'TRON GP', 'GRID', 'NOVA', 'HALO', 'VOLT', '150', '100', '50']
export const ROWS = words.length

export function lettering() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 64 * ROWS
  const c = canvas.getContext('2d')!
  c.fillStyle = '#000'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.fillStyle = '#fff'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = 'italic 900 54px system-ui, sans-serif'
  words.forEach((w, i) => c.fillText(w, 256, i * 64 + 34, 480))
  const texture = new T.CanvasTexture(canvas)
  texture.flipY = false
  texture.anisotropy = 4
  return texture
}

// Severity of a corner by radius: mint, amber, red.
export const grade = (r: number) => (r >= 34 ? 1 : r >= 20 ? 2 : 3)
export const grades: V3[] = [
  [0.2, 0.9, 1],
  [0.25, 1, 0.68],
  [1, 0.66, 0.1],
  [1, 0.14, 0.2],
]
export type Corner = { from: number; to: number; side: number; r: number }
export function corners(t: Track) {
  const list: Corner[] = []
  for (let i = 0; i < t.n; i++) {
    const side = Math.sign(t.k[i])
    if (!side) continue
    const last = list[list.length - 1]
    if (last && last.to === i - 1 && last.side === side) last.to = i
    else list.push({ from: i, to: i, side, r: 1 / Math.abs(t.k[i]) })
  }
  return list
}

// Distance in the plane to the nearest part of the circuit.
export function clearance(t: Track, x: number, z: number) {
  let best = Infinity
  for (let i = 0; i < t.n; i++) {
    const d = (t.x[i] - x) ** 2 + (t.z[i] - z) ** 2
    if (d < best) best = d
  }
  return Math.sqrt(best)
}

// A point `off` metres to the right of sample i and `ahead` metres along it.
export function at(t: Track, i: number, off: number, up = 0, ahead = 0): V3 {
  i = ((i % t.n) + t.n) % t.n
  return [t.x[i] - t.tz[i] * off + t.tx[i] * ahead, t.y[i] + up, t.z[i] + t.tx[i] * off + t.tz[i] * ahead]
}

export function builder() {
  const pos: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    kind: number[] = []
  // Corners run bottom left, bottom right, top left, top right.
  function quad(c: V3[], type: number, rgb: V3, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const uvs = [u0, v1, u1, v1, u0, v0, u1, v0]
    for (const i of [0, 1, 2, 2, 1, 3]) {
      pos.push(...c[i])
      uv.push(uvs[i * 2], uvs[i * 2 + 1])
      col.push(...rgb)
      kind.push(type)
    }
  }
  // A box in the frame of track sample i. UVs are in metres.
  function box(
    t: Track,
    i: number,
    off: number,
    up: number,
    w: number,
    h: number,
    d: number,
    rgb: V3,
    type = SOLID,
    ahead = 0,
  ) {
    const p = (x: number, y: number, z: number) =>
      at(t, i, off + (x * w) / 2, up + (y * h) / 2, ahead + (z * d) / 2)
    const faces: [V3[], number, number][] = [
      [[p(-1, -1, -1), p(1, -1, -1), p(-1, 1, -1), p(1, 1, -1)], w, h],
      [[p(1, -1, 1), p(-1, -1, 1), p(1, 1, 1), p(-1, 1, 1)], w, h],
      [[p(-1, -1, 1), p(-1, -1, -1), p(-1, 1, 1), p(-1, 1, -1)], d, h],
      [[p(1, -1, -1), p(1, -1, 1), p(1, 1, -1), p(1, 1, 1)], d, h],
      [[p(-1, 1, -1), p(1, 1, -1), p(-1, 1, 1), p(1, 1, 1)], w, d],
    ]
    for (const [c, a, b] of faces) quad(c, type, rgb, 0, 0, a, b)
  }
  // Lettering facing riders who come up to sample i.
  function sign(
    t: Track,
    i: number,
    off: number,
    up: number,
    w: number,
    h: number,
    word: string,
    rgb: V3,
    ahead: number,
  ) {
    const row = words.indexOf(word)
    const p = (x: number, y: number) => at(t, i, off + (x * w) / 2, up + (y * h) / 2, ahead)
    // Rows are eight times as wide as tall; crop so letters keep their shape.
    const u = Math.min(1, w / h / 8) / 2
    quad([p(-1, -1), p(1, -1), p(-1, 1), p(1, 1)], TEXT, rgb, 0.5 - u, row / ROWS, 0.5 + u, (row + 1) / ROWS)
  }
  function geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setAttribute('col', new T.Float32BufferAttribute(col, 3))
    g.setAttribute('kind', new T.Float32BufferAttribute(kind, 1))
    g.computeVertexNormals()
    return g
  }
  return { quad, box, sign, geometry }
}

export function structures(t: Track, a: V3, b: V3, tower: boolean) {
  const out = builder(),
    { box, sign, quad } = out
  const dark: V3 = [0.09, 0.085, 0.15],
    steel: V3 = [0.17, 0.17, 0.27],
    white: V3 = [0.92, 0.97, 1]
  const gap = t.length / t.n,
    step = (metres: number) => Math.round(metres / gap)
  const clear = (i: number, off: number, need: number) => {
    const [x, , z] = at(t, i, off)
    return clearance(t, x, z) > need
  }

  // Start gantry, just beyond the line so the whole grid can read it.
  const line = step(16)
  for (const s of [-1, 1]) {
    box(t, line, s * (HALF + 3), 4.5, 0.9, 9, 0.9, steel)
    box(t, line, s * (HALF + 3), 4.5, 0.18, 9, 0.18, a, GLOW, -0.5)
  }
  box(t, line, 0, 9.6, HALF * 2 + 7, 2.6, 0.8, dark)
  box(t, line, 0, 11, HALF * 2 + 7, 0.18, 0.9, a, GLOW)
  box(t, line, 0, 8.2, HALF * 2 + 7, 0.18, 0.9, b, GLOW)
  sign(t, line, 0, 9.6, 14, 2.1, 'TRON:GP', white, -0.45)
  box(t, line, 0, 7.3, 9, 1.3, 0.5, dark)
  for (let i = 0; i < 5; i++) box(t, line, (i - 2) * 1.7, 7.3, 0.9, 0.9, 0.2, [i, 0, 0], LAMP, -0.4)

  // Braking boards on the outside, only where the straight is long enough.
  const list = corners(t)
  list.forEach((c, j) => {
    if (c.r > 40) return
    const before = list[(j + list.length - 1) % list.length]
    const room = ((c.from - before.to + t.n) % t.n) * gap
    for (const [m, word] of [
      [150, '150'],
      [100, '100'],
      [50, '50'],
    ] as const) {
      if (m > room - 8) continue
      const i = c.from - step(m),
        off = -c.side * (WALL - 2.2)
      const tint = grades[grade(c.r)]
      box(t, i, off, 0.45, 0.16, 0.9, 0.16, steel)
      box(t, i, off, 1.9, 3.3, 2, 0.16, dark)
      box(t, i, off, 2.98, 3.3, 0.16, 0.2, tint, GLOW)
      box(t, i, off, 0.82, 3.3, 0.16, 0.2, tint, GLOW)
      sign(t, i, off, 1.9, 3.1, 1.7, word, white, -0.1)
    }
  })

  // Stands: the start straight and the two hardest corners.
  function stand(i: number, side: number, length: number) {
    const near = WALL + 3,
      far = WALL + 15
    for (let s = 0; s < length; s += 12) {
      const j = i + step(s),
        k = j + step(12)
      if (!clear(j, side * far, WALL + 2) || !clear(k, side * far, WALL + 2)) continue
      // Corners share samples with their neighbours, so stands bend unbroken.
      const p = (off: number, up: number, end = false) => at(t, end ? k : j, side * off, up)
      const face = (o0: number, y0: number, o1: number, y1: number, type: number, rgb: V3) =>
        quad([p(o0, y0), p(o0, y0, true), p(o1, y1), p(o1, y1, true)], type, rgb, s, 0, s + 12, 14)
      face(near, 1.4, far, 8.5, CROWD, a)
      face(near, -3, near, 1.4, SOLID, dark)
      face(far, -3, far, 12.5, SOLID, dark)
      face(near + 3, 13.5, far, 12.5, SOLID, steel)
      face(near + 3, 13.3, near + 3, 13.55, GLOW, b)
      box(t, j, side * far, 6, 0.3, 12, 0.3, steel)
    }
  }
  stand(t.n - step(84), -1, 120)
  const hard = [...list].sort((p, q) => p.r - q.r).slice(0, 2)
  for (const c of hard) stand(c.from, -c.side, Math.min(60, (c.to - c.from) * gap + 12))

  // Pit building across from the main stand.
  for (let s = 0; s < 96; s += 12) {
    const i = t.n - step(72) + step(s)
    if (!clear(i, WALL + 14, WALL + 5)) continue
    box(t, i, WALL + 10, 2.5, 10, 9, 11.6, dark)
    // Garage doors: dark bays under a lit lintel.
    for (const z of [-3.6, 0, 3.6]) {
      box(t, i, WALL + 4.95, 1.7, 0.2, 3.4, 3, [a[0] * 0.2, a[1] * 0.2, a[2] * 0.2], GLOW, z)
      box(t, i, WALL + 4.9, 3.55, 0.2, 0.22, 3, a, GLOW, z)
    }
    box(t, i, WALL + 10, 7.3, 11, 0.5, 11.6, steel)
    box(t, i, WALL + 4.6, 7.3, 0.2, 0.2, 11.6, b, GLOW)
  }

  // Light bridges, for the sense of speed.
  const every = step(t.length / Math.round(t.length / 260))
  for (let n = 1, i = every; i < t.n - step(150); i += every, n++) {
    if (!clear(i, -(WALL + 1), WALL - 2) || !clear(i, WALL + 1, WALL - 2)) continue
    const tint = n % 2 ? a : b
    for (const s of [-1, 1]) {
      box(t, i, s * (WALL + 1), 2.5, 0.8, 15, 0.8, steel)
      box(t, i, s * (WALL + 0.55), 5, 0.14, 10, 0.3, tint, GLOW)
    }
    box(t, i, 0, 10.3, WALL * 2 + 3, 1.1, 1, dark)
    box(t, i, 0, 9.65, WALL * 2 + 1, 0.16, 1.1, tint, GLOW)
    box(t, i, 0, 10.95, WALL * 2 + 3, 0.12, 1.1, tint, GLOW)
    sign(t, i, 0, 10.3, 7, 0.95, words[1 + (n % 5)], white, -0.55)
  }

  // Starfall's tower stands on the roomiest spot inside the circuit.
  if (tower) {
    let best = 0,
      from = 0
    for (let i = 0; i < t.n; i += 6)
      for (const off of [-90, -60, 60, 90]) {
        const [x, , z] = at(t, i, off)
        const room = clearance(t, x, z)
        if (room > best) ((best = room), (from = i + off / 1000))
      }
    const i = Math.round(from),
      off = Math.round((from - i) * 1000)
    let y = -t.y[i] - 2
    for (const [w, h] of [
      [34, 70],
      [24, 80],
      [15, 70],
      [8, 50],
      [1.5, 70],
    ]) {
      box(t, i, off, y + h / 2, w, h, w, [0.1, 0.13, 0.26])
      for (const s of [-1, 1]) box(t, i, off + (s * w) / 2, y + h / 2, 0.8, h, 0.8, a, GLOW, -w / 2)
      y += h
      box(t, i, off, y, w * 1.5, 1.2, w * 1.5, b, GLOW)
    }
  }
  return out.geometry()
}
