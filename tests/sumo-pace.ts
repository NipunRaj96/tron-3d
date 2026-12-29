import { Game } from '../src/sim.ts'
for (const [count, teams] of [
  [2, 2],
  [4, 2],
  [8, 2],
  [8, 4],
  [8, 8],
]) {
  let times: number[] = [],
    draws = 0,
    capped = 0
  for (let i = 0; i < 20; i++) {
    const g = new Game(count, true, false, teams, i * 94293)
    g.bikes[0].bot = true
    while (g.status !== 'over' && g.tick < 60 * 240) g.step()
    times.push(g.tick / 60)
    if (g.status !== 'over') capped++
    else if (g.winner === -1) draws++
  }
  times.sort((a, b) => a - b)
  console.log(count, teams, 'teams', { draws, capped, median: (times[9] + times[10]) / 2, max: times.at(-1) })
}
