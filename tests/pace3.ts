// Five fixed control patterns, repeated until the round or match ends.
// All times refer to simulation ticks and exclude countdown/results.
import { Game } from '../src/sim.ts'
const patterns = [0, 1, 17, 5, 9]
for (const count of [2, 4, 8]) {
  for (const lives of [false, true]) {
    const rounds: number[] = []
    let capped = 0
    for (const pattern of patterns) {
      const g = new Game(count, true, lives)
      g.status = 'race'
      for (let tick = 0; tick < 10800 && g.status === 'race'; tick++) {
        g.bikes[0].keys = pattern === 5 || pattern === 9 ? (tick % 180 < 45 ? pattern : 1) : pattern
        g.step()
      }
      if (g.tick === 10800) capped++
      rounds.push(g.tick / 60)
    }
    rounds.sort((a, b) => a - b)
    console.log(
      count,
      lives ? '3 lives' : 'elimination',
      'median seconds',
      rounds[2].toFixed(1),
      'capped',
      capped,
      rounds.map((n) => n.toFixed(1)),
    )
  }
}
