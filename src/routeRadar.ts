import type { Game } from './sim'
import {
  BLADE_FINISH,
  DECK_END,
  DECK_START,
  EDGE,
  LIMIT_X,
  LIMIT_Z,
  RAMP,
  ramps,
  SHELTER,
  shelters,
} from './blade'
import { gpTrack, HALF } from './gp'
import { parkourBounds, parkourGap, parkourObstacles, parkourObstacleZ, parkourJumps } from './parkour'
export function routeRadar(ctx: CanvasRenderingContext2D, g: Game, center: number) {
  const o = g.objective
  if (o?.kind === 'gp') {
    const t = gpTrack(g.mapId)
    const path = (color: string, width: number) => {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.lineJoin = 'round'
      ctx.beginPath()
      for (let i = 0; i < t.n; i += 2) ctx.lineTo(t.x[i], t.z[i])
      ctx.closePath()
      ctx.stroke()
    }
    path('#9fe1ff', HALF * 2 + 4)
    path('#16293d', HALF * 2)
    ctx.fillStyle = '#ffffff'
    ctx.save()
    ctx.translate(t.x[0], t.z[0])
    ctx.rotate(Math.atan2(t.tz[0], t.tx[0]))
    ctx.fillRect(-2, -HALF, 4, HALF * 2)
    ctx.restore()
    return
  }
  if (o?.kind === 'blade') {
    ctx.lineWidth = 2
    ctx.strokeStyle = '#56baff'
    ctx.strokeRect(-LIMIT_X, -LIMIT_Z, 2 * LIMIT_X, 2 * LIMIT_Z)
    ctx.fillStyle = '#9e476d88'
    ctx.fillRect(DECK_START, -EDGE, DECK_END - DECK_START, EDGE * 2)
    ctx.fillStyle = '#7bdbff'
    for (const x of shelters)
      for (const sign of [-1, 1]) ctx.fillRect(x - SHELTER, sign * EDGE - 1, SHELTER * 2, 2)
    ctx.fillStyle = '#ffc85499'
    for (const { x, side } of ramps)
      ctx.fillRect(x - RAMP.half, side > 0 ? RAMP.lip : -RAMP.foot, RAMP.half * 2, RAMP.foot - RAMP.lip)
    ctx.fillStyle = '#6bffc3'
    ctx.fillRect(BLADE_FINISH - 2, -EDGE, 4, EDGE * 2)
    return
  }
  ctx.fillStyle = '#bce8ff40'
  ctx.strokeStyle = '#9fe1ff'
  ctx.lineWidth = 1.5
  const id = g.mapId
  for (let x = Math.floor(center) - 116; x < center + 116; x += 2) {
    if (parkourGap(x, 0, id)) continue
    for (const sign of [-1, 1]) {
      const [a, b] = parkourBounds(x, sign, id)
      ctx.fillRect(x, a, 2, b - a)
      ctx.fillRect(x, sign < 0 ? a : b, 2, 1.6)
    }
  }
  ctx.fillStyle = '#ffb33b'
  for (const [x] of parkourJumps(id)) {
    const a = parkourBounds(x, -1, id)[0],
      b = parkourBounds(x, 1, id)[1]
    ctx.fillRect(x - 5, a, 5, b - a)
  }
  for (const p of parkourObstacles(id)) {
    ctx.beginPath()
    ctx.arc(p.x, parkourObstacleZ(p, g.tick), p.r, 0, Math.PI * 2)
    ctx.fill()
  }
}
