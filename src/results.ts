import { riderName } from './riders.ts'
import { progress } from './objectives.ts'
import { isRunner } from './blade.ts'
import { gpOrder } from './gp.ts'
import { teamCount } from './network.ts'
import { teamNames } from './palette.ts'
import type { Game } from './sim'

export function duration(ticks: number) {
  const secs = Math.floor(ticks / 60)
  return Math.floor(secs / 60) + '∶' + String(secs % 60).padStart(2, '0')
}
export function callsign(id: number, player: number, teams = 2, names: string[] = []) {
  const name = riderName(names[id])
  if (name) return name
  return id === player
    ? 'YOU'
    : teamNames[id % teams].toUpperCase() + (teams === 8 ? '' : ' ' + (1 + Math.floor(id / teams)))
}
function tag(id: number, player: number, g: Game, names: string[]) {
  const teams = teamCount(g)
  return (
    '<strong class="side' + (id % teams) + '"><bdi>' + callsign(id, player, teams, names) + '</bdi></strong>'
  )
}
// Lap and race times, to a tenth of a second.
export const raceTime = (ticks: number) => duration(ticks) + '.' + (Math.floor(ticks / 6) % 10)
// Everyone in finishing order. Team modes group each side, best score first.
export function standing(g: Game) {
  const o = g.objective
  if (o?.kind === 'gp') return gpOrder(g, o)
  return g.bikes
    .slice()
    .sort((a, b) =>
      o?.kind === 'parkour' || o?.kind === 'death'
        ? b.p.x - a.p.x
        : o?.kind === 'race'
          ? progress(b, o) - progress(a, o)
          : a.team - b.team || g.stats[b.id].kos - g.stats[a.id].kos,
    )
    .map((b) => b.id)
}
export function board(g: Game, player: number, names: string[] = []) {
  const st = g.stats[player],
    o = g.objective
  const order = standing(g)
  const line = order
    .map((id) => g.bikes[id])
    .map((b) => {
      const row = g.stats[b.id]
      return (
        '<tr class="' +
        (b.id === player ? 'mine' : '') +
        '"><td>' +
        tag(b.id, player, g, names) +
        (b.id === player && names[b.id] ? ' <em>YOU</em>' : '') +
        (b.bot ? ' <em>BOT</em>' : '') +
        '</td><td>' +
        (o
          ? (o.kind === 'blade'
              ? !b.alive
                ? 'OUT'
                : !isRunner(b, o)
                  ? 'DEFEND'
                  : o.done.includes(b.id)
                    ? 'MISSILES'
                    : 'RUN'
              : o.kind === 'gp'
                ? 'P' + (order.indexOf(b.id) + 1)
                : o.kind === 'ctf'
                  ? o.captures[b.id]
                  : o.passed[b.id]) + '</td><td>'
          : '') +
        // Nobody is knocked out in Tron:GP. Show how long each rider took instead.
        (o?.kind === 'gp'
          ? o.times[b.id]
            ? raceTime(o.times[b.id])
            : '—'
          : row.kos + '</td><td>' + row.falls) +
        '</td><td>' +
        row.top +
        '</td></tr>'
      )
    })
    .join('')
  return (
    '<table class="standings"><thead><tr><th>RIDER</th>' +
    (o
      ? '<th>' +
        (o.kind === 'ctf'
          ? 'CAPS'
          : o.kind === 'gp'
            ? 'PLACE'
            : o.kind === 'blade'
              ? 'ROLE'
              : o.kind !== 'race'
                ? 'SECT'
                : 'GATES') +
        '</th>'
      : '') +
    (o?.kind === 'gp' ? '<th>TIME</th>' : '<th>KOs</th><th>FALLS</th>') +
    '<th>TOP KM/H</th></tr></thead><tbody>' +
    line +
    '</tbody></table>' +
    '<div class="run"><span>' +
    duration(g.elapsed) +
    ' RIDE</span><span>' +
    (o?.kind === 'gp'
      ? 'PLACE</span><span>P' + (order.indexOf(player) + 1)
      : o
        ? (o.kind === 'ctf'
            ? 'CAPTURES'
            : o.kind === 'blade'
              ? 'ROUNDS'
              : o.kind !== 'race'
                ? 'SECTIONS'
                : 'GATES') +
          '</span><span>' +
          g.score.join(' / ')
        : g.sumo
          ? 'DOME ' + (g.sumo.index + 1) + '</span><span>' + (g.bikes[player].alive ? 'SURVIVED' : 'OUT')
          : (st.wall / 60).toFixed(1) + 's WALL</span><span>' + (st.flight / 60).toFixed(1) + 's AIR') +
    '</span></div>'
  )
}
export function feed(g: Game, player: number, names: string[] = []) {
  return g.crashes
    .slice(-3)
    .reverse()
    .map(
      (e) =>
        '<div>' +
        (e.owner === -3
          ? 'PARKED'
          : e.owner === -2
            ? 'BARRIER'
            : e.owner < 0
              ? 'OUTSIDE'
              : tag(e.owner, player, g, names)) +
        (e.owner === e.victim ? ' &nbsp;OWN TRAIL' : ' &nbsp;▸&nbsp; ' + tag(e.victim, player, g, names)) +
        '</div>',
    )
    .join('')
}
