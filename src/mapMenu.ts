import { maps, type MapId } from './maps.ts'
import { gpLocked, gpTrack, isGp } from './gp.ts'
import { arenaFor } from './arena.ts'
import { sumoBumpers } from './sumo.ts'
import { bounds, gateCenter, gateHalf, gates, jumpX, landingX, pillars } from './death.ts'
import type { Game } from './sim.ts'

const colors: Record<MapId, string> = {
  viaduct: '#ffbf41',
  helix: '#7ce4ff',
  bastion: '#ff6574',
  skyrail: '#81eaff',
  magma: '#ff8247',
  foundry: '#ff9048',
  rift: '#c497ff',
  undertow: '#52ffd2',
  switchyard: '#ffd064',
  circuit: '#aafa88',
  redline: '#ff7a52',
  seabreak: '#4fd6ff',
  northlight: '#7dffb0',
  sunhill: '#ffd35c',
  starfall: '#9cc2ff',
  plunge: '#d08bff',
}
function diagram(key: MapId) {
  const tint = colors[key]
  let shapes = ''
  if (isGp(key)) {
    const t = gpTrack(key),
      points = Array.from({ length: Math.ceil(t.n / 5) }, (_, i) => [t.x[i * 5], t.z[i * 5]])
    const [xs, zs] = [0, 1].map((k) => points.map((p) => p[k]))
    const left = Math.min(...xs),
      top = Math.min(...zs),
      wide = Math.max(...xs) - left,
      tall = Math.max(...zs) - top,
      scale = 300 / Math.max(wide, tall)
    const path = points
      .map(
        ([x, z]) => Math.round((x - left - wide / 2) * scale) + ' ' + Math.round((z - top - tall / 2) * scale),
      )
      .join('L')
    shapes = '<path fill="none" stroke-width="15" stroke-linejoin="round" d="M' + path + 'Z"/>'
  } else if (key === 'bastion') {
    shapes =
      '<path d="M-144-88H144V88H-144Z" fill="none" stroke-width="13"/><path d="M-90-90v80M0 90V10M90-90v80" stroke-width="22"/><path stroke="#7ce4ff" stroke-width="12" d="M-118 48H109"/>'
  } else if (key === 'skyrail' || key === 'magma') {
    shapes =
      '<path fill="none" stroke-width="34" d="M-156 64h66l35-65M-29-48H35L69 5M95 48H162"/><path stroke="white" stroke-width="13" d="M149-2V96"/>'
  } else if (key === 'viaduct') {
    shapes =
      '<path fill="none" stroke-width="20" d="M-162 2h35l34-62 42 62 44 0 32-45 49 45h89M-127 2l34 77 42-77M-7 2l32 90 49-90"/><path stroke="white" stroke-width="12" d="M-32-25v54M139-34v69"/>'
  } else if (key === 'circuit') {
    shapes =
      '<circle r="116" fill="none" stroke-width="48"/><path d="M0-140v40m0 0v16m0 210v26m123-153h28M-81 0h-40" stroke="#111a26" stroke-width="14"/>'
  } else {
    shapes =
      '<circle r="154" stroke-width="10" fill="none"/><circle r="137" stroke-width="1" fill="currentColor" opacity=".12"/>'
    if (key === 'helix')
      shapes +=
        '<ellipse rx="105" ry="77" fill="none" stroke-width="10"/><ellipse rx="62" ry="45" fill="none" stroke-width="13"/>'
    for (const w of sumoBumpers(key))
      shapes +=
        '<rect x="' +
        (w.x - w.r) +
        '" y="' +
        (w.z - w.half - w.r) +
        '" width="' +
        2 * w.r +
        '" height="' +
        2 * (w.half + w.r) +
        '" rx="' +
        w.r +
        '"/>'
    for (const p of arenaFor(key).posts)
      shapes += '<circle cx="' + p.x + '" cy="' + p.z + '" r="' + (p.r + 6) + '"/>'
    for (const p of arenaFor(key).pads)
      shapes += '<circle fill="#87ffcd" cx="' + p.x + '" cy="' + p.z + '" r="11"/>'
  }
  return (
    '<svg aria-hidden="true" viewBox="-180 -180 360 360" fill="' +
    tint +
    '" stroke="' +
    tint +
    '">' +
    shapes +
    '</svg>'
  )
}
export function mapMenu(
  current: MapId,
  order: readonly MapId[],
  level = 0,
  notes: Partial<Record<MapId, string>> = {},
) {
  return (
    '<div class="tracks">' +
    order
      .map((key) => {
        const [title, hint] = maps[key],
          locked = gpLocked(key, level)
        return (
          '<button id="map-' +
          key +
          '" aria-pressed="' +
          (key === current) +
          '"' +
          (locked ? ' disabled' : '') +
          '>' +
          diagram(key) +
          '<span><b>' +
          title +
          '</b>' +
          (key === current ? '<em>Selected</em>' : locked ? '<em>Locked</em>' : '') +
          '<small>' +
          (locked ? locked.replace(/^.*?for you\. /, '') : hint) +
          (notes[key] ? ' <i>' + notes[key] + '</i>' : '') +
          '</small></span></button>'
        )
      })
      .join('') +
    '</div>'
  )
}

// The overhead view uses the very same limits as collision and placement.
export function drawMapDetails(ctx: CanvasRenderingContext2D, g: Game, centerX: number) {
  if (g.objective?.kind === 'death') {
    const start = Math.floor(centerX) - 112
    ctx.fillStyle = '#5cb6ff26'
    ctx.lineWidth = 1.2
    ctx.strokeStyle = '#b3daff9c'
    for (const s of [-1, 1]) {
      const band = (lo: number, hi: number) => {
        if (lo >= hi) return
        ctx.beginPath()
        for (let x = lo; x <= hi; x += 2) ctx.lineTo(x, bounds(x, s)[0])
        for (let x = hi; x >= lo; x -= 2) ctx.lineTo(x, bounds(x, s)[1])
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
      }
      if (s < 0) {
        band(start, Math.min(start + 224, jumpX))
        band(Math.max(start, landingX), start + 224)
      } else band(start, start + 224)
    }
    ctx.fillStyle = '#ff9c38'
    for (let i = 0; i < gates.length; i++) {
      const z = gateCenter(i, g.tick)
      ctx.fillRect(gates[i] - 2, -26, 4, 26 + z - gateHalf)
      ctx.fillRect(gates[i] - 2, z + gateHalf, 4, 26 - z - gateHalf)
    }
    for (const p of pillars) {
      ctx.beginPath()
      ctx.arc(p.x, p.z, p.r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#7effbb'
    ctx.fillRect(1599, -26, 3, 52)
    return
  }
  // Steel grey, so nobody mistakes a stack for a rider.
  ctx.fillStyle = '#8ea3b9b0'
  const arena = arenaFor(g.mapId)
  for (const p of arena.posts) {
    ctx.beginPath()
    ctx.arc(p.x, p.z, p.r, 0, Math.PI * 2)
    ctx.fill()
  }
  for (const w of sumoBumpers(g.mapId)) {
    ctx.beginPath()
    ctx.arc(w.x, w.z - w.half, w.r, Math.PI, Math.PI * 2)
    ctx.arc(w.x, w.z + w.half, w.r, 0, Math.PI)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = '#79ffbd'
  for (const p of arena.pads) {
    ctx.beginPath()
    ctx.arc(p.x, p.z, p.r, 0, Math.PI * 2)
    ctx.fill()
  }
}
