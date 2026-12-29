import type { Game } from './sim'
import { BLADE_FINISH, bulkheads, EDGE, LIMIT_X, LIMIT_Z, shields, START_X, RAMP_END } from './blade'
import { parkourBounds, parkourGap, parkourObstacles, parkourObstacleZ, parkourJumps } from './parkour'
export function routeRadar(ctx: CanvasRenderingContext2D, g: Game, center: number) {
  const o = g.objective
  if (o?.kind === 'blade') {
    ctx.lineWidth = 2
    ctx.strokeStyle = '#56baff'
    ctx.strokeRect(-LIMIT_X, -LIMIT_Z, 2 * LIMIT_X, 2 * LIMIT_Z)
    ctx.fillStyle = '#9e476d88'
    ctx.fillRect(START_X - 12, -EDGE, RAMP_END - START_X + 12, EDGE * 2)
    ctx.fillStyle = '#ffc854'
    for (const { x, lo, hi } of bulkheads) ctx.fillRect(x - 2, lo, 4, hi - lo)
    ctx.fillStyle = '#7bdbff'
    for (const x of shields) for (const sign of [-1, 1]) ctx.fillRect(x - 12, sign * EDGE - 1, 24, 2)
    ctx.fillStyle = '#6bffc3'
    ctx.fillRect(BLADE_FINISH - 2, -EDGE, 4, EDGE * 2)
    for (const beam of o.beams) {
      ctx.strokeStyle = beam.fire > g.tick ? '#ff981f' : '#ffffff'
      ctx.beginPath()
      ctx.moveTo(beam.x, beam.z)
      ctx.lineTo(beam.tx, beam.tz)
      ctx.stroke()
    }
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
