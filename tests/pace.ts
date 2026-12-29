// Same input scripts for each size. Time excludes countdown and results.
import { Game } from '../src/sim.ts'
const median = (xs: number[]) => {
  xs.sort((a, b) => a - b)
  return ((xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2).toFixed(1)
}
for (const count of [2, 4, 8]) {
  const durations: number[] = [],
    contacts: number[] = []
  let capped = 0
  for (const keys of [0, 1, 17, 3, 4, 5, 6, 7])
    for (let round = 0; round < 5; round++) {
      const g = new Game(count)
      g.score = [Math.floor(round / 2), Math.ceil(round / 2)]
      g.status = 'race'
      let contact = 0
      for (let t = 0; t < 3600 && g.status === 'race'; t++) {
        g.bikes[0].keys =
          keys === 7
            ? t % 240 < 85
              ? 5
              : t % 240 < 160
                ? 9
                : 1
            : keys <= 1 || keys === 17
              ? keys
              : 1 | (t % 180 < 45 ? (keys % 2 === 0 ? 4 : 8) : 0) | (keys >= 5 ? 16 : 0)
        g.step()
        if (!contact && g.bikes.some((b) => !b.alive)) contact = g.tick
      }
      if (!contact || g.tick === 3600) capped++
      durations.push(g.tick / 60)
      contacts.push((contact || 3600) / 60)
    }
  console.log(
    count + ' bikes / 40 rounds, median seconds to first crash',
    median(contacts),
    'to end',
    median(durations),
    'capped at 60s',
    capped,
  )
}
